import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetReady, GRACE_MS, useServerReady } from './useServerReady'

type Answer = { ready: boolean; stage: string } | 'down'

// each call to /ready takes the next answer; the last one repeats
function serve(...answers: Answer[]) {
  const fn = vi.fn(async () => {
    const a = answers.length > 1 ? answers.shift()! : answers[0]
    if (a === 'down') throw new TypeError('fetch failed')
    return new Response(JSON.stringify(a), { status: a.ready ? 200 : 503, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

const flush = () => act(async () => {
  await vi.advanceTimersByTimeAsync(0)
})
const wait = (ms: number) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms)
})

beforeEach(() => {
  vi.useFakeTimers()
  forgetReady()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the 800 ms rule', () => {
  it('a warm server never shows the waking screen', async () => {
    serve({ ready: true, stage: 'ready' })
    const { result } = renderHook(useServerReady)
    expect(result.current).toMatchObject({ stage: 'asleep', show: false })
    await flush()
    expect(result.current).toMatchObject({ stage: 'ready', show: false })
    await wait(GRACE_MS * 2)
    expect(result.current.show).toBe(false)
  })

  it('a slow answer (ready after 700 ms) never shows it', async () => {
    const ok = () => new Response(JSON.stringify({ ready: true, stage: 'ready' }), { status: 200 })
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => setTimeout(() => done(ok()), 700))))
    const { result } = renderHook(useServerReady)
    await wait(700)
    expect(result.current).toMatchObject({ stage: 'ready', show: false })
    await wait(GRACE_MS * 2)
    expect(result.current.show).toBe(false)
  })

  it('an answer that is not ready yet shows it at 800 ms', async () => {
    serve({ ready: false, stage: 'loading_models' })
    const { result } = renderHook(useServerReady)
    await wait(GRACE_MS)
    expect(result.current).toMatchObject({ stage: 'loading_models', show: true })
  })

  it('a cold server shows it after 800 ms with the real stage', async () => {
    serve('down', { ready: false, stage: 'starting' }, { ready: false, stage: 'loading_models' }, { ready: true, stage: 'ready' })
    const { result } = renderHook(useServerReady)
    await wait(GRACE_MS - 1)
    expect(result.current).toMatchObject({ stage: 'asleep', show: false })
    await wait(1)
    expect(result.current).toMatchObject({ stage: 'asleep', show: true })
    await wait(200) // second poll at 1 s
    expect(result.current.stage).toBe('starting')
    await wait(2000)
    expect(result.current.stage).toBe('loading_models')
    await wait(5000)
    expect(result.current).toMatchObject({ stage: 'ready', show: true })
  })

  it('once ready, a later screen does not ask again', async () => {
    const fetchFn = serve({ ready: true, stage: 'ready' })
    const first = renderHook(useServerReady)
    await flush()
    first.unmount()
    const calls = fetchFn.mock.calls.length
    const { result } = renderHook(useServerReady)
    expect(result.current).toMatchObject({ stage: 'ready', show: false })
    await wait(GRACE_MS * 2)
    expect(fetchFn.mock.calls.length).toBe(calls)
  })
})

describe('polling', () => {
  it('backs off 1 s, 2 s, then every 5 s', async () => {
    const fetchFn = serve('down')
    renderHook(useServerReady)
    await flush()
    const at = [1000, 2000, 5000, 5000]
    for (const [i, ms] of at.entries()) {
      await wait(ms - 1)
      expect(fetchFn).toHaveBeenCalledTimes(i + 1)
      await wait(1)
      expect(fetchFn).toHaveBeenCalledTimes(i + 2)
    }
  })

  it('stops on unmount and aborts the request in flight', async () => {
    let signal: AbortSignal | undefined
    const fetchFn = vi.fn((_u: string, init: RequestInit) => {
      signal = init.signal ?? undefined
      return new Promise<Response>(() => {})
    })
    vi.stubGlobal('fetch', fetchFn)
    const { unmount } = renderHook(useServerReady)
    await flush()
    unmount()
    expect(signal?.aborted).toBe(true)
    await wait(60_000)
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('stops on failed; retry starts again', async () => {
    const fetchFn = serve({ ready: false, stage: 'failed' }, { ready: true, stage: 'ready' })
    const { result } = renderHook(useServerReady)
    await wait(GRACE_MS)
    expect(result.current).toMatchObject({ stage: 'failed', show: true })
    await wait(30_000)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    act(() => result.current.retry())
    expect(result.current.stage).toBe('asleep')
    await flush()
    expect(result.current).toMatchObject({ stage: 'ready', show: true })
  })

  it('a 503 without a stage (a proxy in front of a sleeping host) counts as asleep', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>busy</html>', { status: 503 })))
    const { result } = renderHook(useServerReady)
    await wait(GRACE_MS)
    expect(result.current).toMatchObject({ stage: 'asleep', show: true })
  })
})

describe('review fixes', () => {
  it('a dropped poll after a real stage keeps that stage (steps never go backwards)', async () => {
    serve({ ready: false, stage: 'loading_models' }, 'down', 'down')
    const { result } = renderHook(useServerReady)
    await wait(GRACE_MS)
    expect(result.current.stage).toBe('loading_models')
    await wait(3000)
    expect(result.current.stage).toBe('loading_models')
  })

  it('retry restarts the clock', async () => {
    serve({ ready: false, stage: 'failed' })
    const { result } = renderHook(useServerReady)
    await wait(90_000)
    const first = result.current.since
    act(() => result.current.retry())
    expect(result.current.since - first).toBe(90_000)
  })
})
