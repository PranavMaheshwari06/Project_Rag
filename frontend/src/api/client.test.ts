import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { ApiError, API_BASE, chatStream, getProgrammes, getReady, parseRetryAfter, postCheck, postFeedback, request } from './client'
import demo from '../generated/demo/india-cs.json'
import { useCountdown } from './useCountdown'
import oneshot from '../../fixtures/chat/oneshot-answered.sse?raw'

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const fn = vi.fn(impl)
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const programme = {
  slug: 'tum-informatics', university: 'TUM', programme: 'Informatics', degree: 'MSc', intakes: ['winter'],
  language_of_instruction: 'English', rules_stale: false, source_doc_ids: ['de/tum/x'], tier: 'human',
}

describe('fetch wrapper', () => {
  it('sends JSON to the API base and returns the validated body', async () => {
    const fetchFn = stubFetch(() => json({ programmes: [programme] }))
    await expect(getProgrammes()).resolves.toEqual({ programmes: [programme] })
    expect(fetchFn.mock.calls[0][0]).toBe(`${API_BASE}/programmes`)
  })

  it('reports a body that breaks the contract instead of passing it on', async () => {
    stubFetch(() => json({ programmes: [{ ...programme, tier: 'guess' }] }))
    await expect(getProgrammes()).rejects.toMatchObject({ kind: 'bad_response' })
    stubFetch(() => new Response('<html>', { status: 200 }))
    await expect(getProgrammes()).rejects.toMatchObject({ kind: 'bad_response' })
  })

  it('turns a 422 into field errors keyed by the field path, with the request id', async () => {
    stubFetch(() => json({
      detail: [
        { loc: ['body', 'profile', 'grade'], msg: 'must be a number', type: 'x' },
        { loc: ['body', 'profile', 'grade'], msg: 'second message', type: 'x' },
        { loc: ['body', 'targets', 0], msg: 'unknown programme', type: 'x' },
      ],
      request_id: 'r-1',
    }, 422, { 'x-request-id': 'r-1' }))
    const err = await request('/eligibility/check', { method: 'POST', body: {} }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ kind: 'validation', status: 422, requestId: 'r-1' })
    expect(err.fieldErrors).toEqual({ 'profile.grade': 'must be a number', 'targets.0': 'unknown programme' })
  })

  it('turns a 429 into a retry time from Retry-After', async () => {
    vi.useFakeTimers({ now: 1_000_000 })
    stubFetch(() => json({ detail: 'slow down' }, 429, { 'Retry-After': '30' }))
    await expect(request('/answer')).rejects.toMatchObject({ kind: 'rate_limited', retryAt: 1_030_000 })
    stubFetch(() => json({ detail: 'slow down' }, 429))
    await expect(request('/answer')).rejects.toMatchObject({ kind: 'rate_limited', retryAt: undefined })
  })

  it("shows its own words, never the server's detail, and keeps field names off the object prototype", async () => {
    stubFetch(() => json({ detail: '<b>internal trace</b>' }, 500))
    const err = await request('/answer').catch((e) => e)
    expect(err.message).not.toContain('internal')
    stubFetch(() => json({ detail: [{ loc: ['body'], msg: 'missing body', type: 'x' }] }, 422))
    const v = await request('/answer').catch((e) => e)
    expect(v.fieldErrors).toEqual({ '': 'missing body' })
    expect(v.fieldErrors.constructor).toBeUndefined()
  })

  it('turns 503 and other statuses into their own kinds', async () => {
    stubFetch(() => json({ detail: 'model unavailable' }, 503))
    await expect(request('/profile/parse')).rejects.toMatchObject({ kind: 'unavailable', status: 503 })
    stubFetch(() => new Response('oops', { status: 500 }))
    await expect(request('/answer')).rejects.toMatchObject({ kind: 'http', status: 500 })
  })

  it('tells a network failure, a timeout and a caller abort apart', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(request('/health')).rejects.toMatchObject({ kind: 'network' })

    // like real fetch: rejects at once on an aborted signal, otherwise when the signal aborts
    const hang = (_: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      if (init.signal!.aborted) reject(init.signal!.reason)
      init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
    })
    stubFetch(hang)
    await expect(request('/health', { timeoutMs: 10 })).rejects.toMatchObject({ kind: 'timeout' })

    const caller = new AbortController()
    const pending = request('/health', { signal: caller.signal })
    caller.abort()
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' })
    await expect(request('/health', { signal: caller.signal })).rejects.toMatchObject({ kind: 'aborted' })
  })

  // a body that arrives slowly or never ends is still bounded: the timeout runs until the body is read
  const dripping = (init: RequestInit, first = '{"programmes": [') => new Response(new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(first))
      init.signal!.addEventListener('abort', () => c.error(init.signal!.reason))
    },
  }))

  it('times out, or reports the caller leaving, while the body is still arriving', async () => {
    stubFetch((_, init) => dripping(init))
    await expect(getProgrammes({ timeoutMs: 20 })).rejects.toMatchObject({ kind: 'timeout' })
    const caller = new AbortController()
    const pending = getProgrammes({ signal: caller.signal })
    setTimeout(() => caller.abort(), 5)
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' })
  })

  it('refuses a body larger than the cap', async () => {
    stubFetch(() => json({ programmes: [], pad: 'x'.repeat(6_000_000) })) // valid to the schema, only too big
    await expect(getProgrammes()).rejects.toMatchObject({ kind: 'bad_response' })
  })

  it('reads the readiness stage from a 503 too', async () => {
    stubFetch(() => json({ ready: false, stage: 'loading_models' }, 503))
    await expect(getReady()).resolves.toEqual({ ready: false, stage: 'loading_models' })
    stubFetch(() => json({ detail: 'proxy down' }, 503))
    await expect(getReady()).rejects.toMatchObject({ kind: 'unavailable' })
  })
})

describe('Retry-After', () => {
  it('reads seconds or an HTTP date, caps it, and ignores nonsense', () => {
    expect(parseRetryAfter('12', 0)).toBe(12_000)
    expect(parseRetryAfter(new Date(60_000).toUTCString(), 0)).toBe(60_000)
    expect(parseRetryAfter('999999', 0)).toBe(3_600_000)
    expect(parseRetryAfter('soon', 0)).toBeUndefined()
    expect(parseRetryAfter(null, 0)).toBeUndefined()
  })

  it('counts down to zero and restarts for a new retry time', () => {
    vi.useFakeTimers({ now: 0 })
    const { result, rerender } = renderHook(({ at }) => useCountdown(at), { initialProps: { at: 3_000 as number | undefined } })
    expect(result.current).toBe(3)
    act(() => vi.advanceTimersByTime(2_100))
    expect(result.current).toBe(1)
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current).toBe(0)
    rerender({ at: Date.now() + 5_000 })
    expect(result.current).toBe(5)
    rerender({ at: undefined })
    expect(result.current).toBe(0)
  })
})

describe('chat stream', () => {
  const ask = { query: 'q', mode: 'auto', profile_confirmed: false } as const

  it('fails when the stream ends before an answer or error event', async () => {
    stubFetch(() => new Response(oneshot.split('event: answer')[0]))
    const run = (async () => { for await (const _ of chatStream(ask)) void _ })()
    await expect(run).rejects.toMatchObject({ kind: 'network' })
  })

  it('reports an oversized frame as a broken answer, not a dropped connection', async () => {
    stubFetch(() => new Response('data: ' + 'x'.repeat(1_100_000)))
    const run = (async () => { for await (const _ of chatStream(ask)) void _ })()
    await expect(run).rejects.toMatchObject({ kind: 'bad_response' })
  })

  it('cancels the connection when the reader stops early', async () => {
    let cancelled = false
    stubFetch(() => new Response(new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode(oneshot)) },
      cancel() { cancelled = true },
    })))
    for await (const _ of chatStream(ask)) break
    expect(cancelled).toBe(true)
  })

  it('posts the question and yields the transcript events', async () => {
    const fetchFn = stubFetch(() => new Response(oneshot, { headers: { 'content-type': 'text/event-stream' } }))
    const types: string[] = []
    for await (const e of chatStream({ query: 'TUM semester fee?', mode: 'auto', profile_confirmed: false })) types.push(e.type)
    expect(types).toEqual(['sources', 'answer'])
    expect(fetchFn.mock.calls[0][1]).toMatchObject({ method: 'POST', body: JSON.stringify({ query: 'TUM semester fee?', mode: 'auto', profile_confirmed: false }) })
  })

  it('hands the answer\'s request id to the caller as soon as the headers arrive', async () => {
    stubFetch(() => new Response(oneshot, { headers: { 'content-type': 'text/event-stream', 'x-request-id': 'req_abc-1' } }))
    const ids: string[] = []
    const seen: string[] = []
    for await (const e of chatStream(ask, { onRequestId: (id) => (ids.push(id), seen.push('id')) })) seen.push(e.type)
    expect(ids).toEqual(['req_abc-1'])
    expect(seen[0]).toBe('id')
  })

  it('gives no id when the server sent none', async () => {
    stubFetch(() => new Response(oneshot))
    const ids: string[] = []
    for await (const _ of chatStream(ask, { onRequestId: (id) => ids.push(id) })) void _
    expect(ids).toEqual([])
  })

  it('stops with "aborted" when the caller leaves mid-stream', async () => {
    const caller = new AbortController()
    stubFetch((_, init) => new Response(new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('event: error\ndata: {"detail": "x"}\n\n'))
        init.signal!.addEventListener('abort', () => c.error(init.signal!.reason))
      },
    })))
    const seen: string[] = []
    const run = (async () => {
      for await (const e of chatStream({ query: 'q', mode: 'auto', profile_confirmed: false }, { signal: caller.signal })) {
        seen.push(e.type)
        caller.abort()
      }
    })()
    await expect(run).rejects.toMatchObject({ kind: 'aborted' })
    expect(seen).toEqual(['error'])
  })
})

describe('eligibility check', () => {
  const body = {
    profile: { schema_version: 'profile-v5' as const, degree_country: 'India' }, profile_confirmed: true as const,
    country: 'Germany', intake: 'winter' as const, starting_year: 2027, as_of: '2026-12-03', targets: ['tum-m-sc-informatics'],
  }

  it('posts the request and reads a real engine response (the bundled demo, written by the backend)', async () => {
    const fetchFn = stubFetch(() => json(demo))
    const res = await postCheck(body)
    expect(res.results.map((r) => r.slug)).toEqual(demo.results.map((r) => r.slug))
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe(`${API_BASE}/eligibility/check`)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual(body)
  })

  it('refuses a response whose verdict is not one the UI knows', async () => {
    const broken = structuredClone(demo)
    ;(broken.results[0].report.criteria[0] as { verdict: string }).verdict = 'probably'
    stubFetch(() => json(broken))
    await expect(postCheck(body)).rejects.toMatchObject({ kind: 'bad_response' })
  })
})

describe('feedback', () => {
  const note = { request_id: 'req_abc-1', note: 'The fee is wrong', consent: true } as const

  it('posts exactly the id, the note and the consent, and reads the stored reply', async () => {
    const fetchFn = stubFetch(() => json({ stored: true, kept_days: 90 }, 201))
    expect(await postFeedback(note)).toEqual({ stored: true, kept_days: 90 })
    expect(String(fetchFn.mock.calls[0][0])).toBe(`${API_BASE}/feedback`)
    expect(JSON.parse(fetchFn.mock.calls[0][1].body as string)).toEqual(note)
  })

  it('a reply that breaks the contract is an error, not a saved note', async () => {
    stubFetch(() => json({ stored: 'yes' }, 201))
    await expect(postFeedback(note)).rejects.toMatchObject({ kind: 'bad_response' })
  })

  it('tells 429 and 503 apart', async () => {
    stubFetch(() => json({ detail: 'full' }, 429, { 'Retry-After': '86400' }))
    await expect(postFeedback(note)).rejects.toMatchObject({ kind: 'rate_limited' })
    stubFetch(() => json({ detail: 'x' }, 503))
    await expect(postFeedback(note)).rejects.toMatchObject({ kind: 'unavailable' })
  })
})
