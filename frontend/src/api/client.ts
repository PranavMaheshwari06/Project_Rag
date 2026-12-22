// The one way the UI talks to the API: a timeout on every request, the caller's abort, typed failures, and a
// validated body. Screens catch ApiError and switch on `kind`.
import * as z from 'zod/mini'
import { DEFAULT_API_BASE } from '../../csp'
import type { components } from './schema'
import { answerEvent, checkResponse, errorBody, errorEvent, escalatedEvent, feedbackStored, programmes, quota, readiness, sourcesEvent, stepEvent } from './schemas'
import { readSse, SseError } from './sse'

// a production build refuses to run without VITE_API_BASE (vite.config.ts); the default is for the dev server
export const API_BASE = (import.meta.env.VITE_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '')
const TIMEOUT_MS = 20_000
const MAX_RETRY_MS = 3_600_000 // a broken or hostile Retry-After must not lock the form for days
const MAX_BODY_CHARS = 5_000_000 // the largest real body (a report for several programmes) is far below this

export type ApiErrorKind =
  | 'network' | 'timeout' | 'aborted' | 'validation' | 'rate_limited' | 'unavailable' | 'http' | 'bad_response'

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly extra: {
      status?: number
      requestId?: string
      fieldErrors?: Record<string, string> // 422: 'profile.grade' -> message, first message per field
      retryAt?: number // 429: epoch ms when a retry is allowed
      body?: unknown // the parsed error body, for a caller that reads a 503 (readiness)
    } = {},
  ) {
    super(message)
  }
  get status() { return this.extra.status }
  get requestId() { return this.extra.requestId }
  get fieldErrors() { return this.extra.fieldErrors }
  get retryAt() { return this.extra.retryAt }
}

export interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number // covers the whole body for JSON; a stream's body is stopped by the caller's signal instead
}

/** fetch, then `read` the body, under one deadline and the caller's signal. Without `read` it returns the Response
 * when the headers arrive (a stream): the caller's signal still stops the body after that. */
export async function request<T = Response>(path: string, opts: RequestOptions = {}, read?: (res: Response) => Promise<T>): Promise<T> {
  const timer = new AbortController()
  const timeout = setTimeout(() => timer.abort(), opts.timeoutMs ?? TIMEOUT_MS)
  // forwarded by hand: AbortSignal.any needs Safari 17.4
  const forward = () => timer.abort()
  opts.signal?.addEventListener('abort', forward, { once: true })
  if (opts.signal?.aborted) timer.abort()
  try {
    const res = await fetch(API_BASE + path, {
      method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
      headers: opts.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: timer.signal,
    })
    if (!res.ok) throw await errorFrom(res)
    return read ? await read(res) : (res as T)
  } catch (e) {
    if (opts.signal?.aborted) throw new ApiError('aborted', 'The request was cancelled.')
    if (timer.signal.aborted) throw new ApiError('timeout', 'The server took too long to answer.')
    if (e instanceof ApiError) throw e
    throw new ApiError('network', 'Could not reach the server.')
  } finally {
    clearTimeout(timeout)
    if (read) opts.signal?.removeEventListener('abort', forward) // a stream keeps it until the caller is done
  }
}

/** The body as JSON, at most MAX_BODY_CHARS; undefined if it is not JSON. */
async function readJson(res: Response): Promise<unknown> {
  const reader = res.body?.getReader()
  if (!reader) return undefined
  const decoder = new TextDecoder()
  let text = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
    if (text.length > MAX_BODY_CHARS) {
      reader.cancel().catch(() => {})
      throw new ApiError('bad_response', UNREADABLE, { status: res.status, requestId: requestIdOf(res) })
    }
  }
  try {
    return JSON.parse(text + decoder.decode())
  } catch {
    return undefined
  }
}

const UNREADABLE = 'The server sent an answer this page cannot read.'
const requestIdOf = (res: Response) => res.headers.get('x-request-id') ?? undefined

// the server's own `detail` is untrusted text: screens show these fixed messages (422 field messages excepted)
const MESSAGES = {
  rate_limited: 'Too many requests. Please wait a moment.',
  unavailable: 'The service is busy or still starting.',
  http: 'The server could not handle this request.',
}

async function errorFrom(res: Response): Promise<ApiError> {
  const body = await readJson(res)
  const parsed = errorBody.safeParse(body)
  const detail = parsed.success ? parsed.data.detail : undefined
  const base = { status: res.status, requestId: requestIdOf(res), body }
  if (res.status === 422) {
    const fieldErrors: Record<string, string> = Object.create(null) // keys come from the server
    for (const e of Array.isArray(detail) ? detail : []) {
      const field = e.loc.slice(e.loc[0] === 'body' ? 1 : 0).join('.')
      fieldErrors[field] ??= e.msg
    }
    return new ApiError('validation', 'Some fields need a fix.', { ...base, fieldErrors })
  }
  if (res.status === 429) {
    const wait = parseRetryAfter(res.headers.get('Retry-After'), Date.now())
    return new ApiError('rate_limited', MESSAGES.rate_limited, { ...base, retryAt: wait === undefined ? undefined : Date.now() + wait })
  }
  const kind = res.status === 503 ? 'unavailable' : 'http'
  return new ApiError(kind, MESSAGES[kind], base)
}

/** Retry-After as milliseconds to wait: delay-seconds or an HTTP date, capped at an hour; undefined if unreadable. */
export function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now
  return Number.isNaN(ms) ? undefined : Math.min(Math.max(ms, 0), MAX_RETRY_MS)
}

async function parsed<T>(res: Response, schema: z.ZodMiniType<T>): Promise<T> {
  const result = schema.safeParse(await readJson(res))
  if (!result.success) throw new ApiError('bad_response', UNREADABLE, { status: res.status, requestId: requestIdOf(res) })
  return result.data
}

export async function getJson<T>(path: string, schema: z.ZodMiniType<T>, opts?: RequestOptions): Promise<T> {
  return request(path, opts, (res) => parsed(res, schema))
}

export const getProgrammes = (opts?: RequestOptions) => getJson('/programmes', programmes, opts)

/** What is left of this visitor's written answers today. */
export const getQuota = (opts?: RequestOptions) => getJson('/quota', quota, opts)

/** The engine's verdicts for a confirmed profile; no LLM, so it answers in milliseconds once the server is awake. */
export const postCheck = (body: components['schemas']['CheckRequest'], opts?: Omit<RequestOptions, 'body' | 'method'>) =>
  request('/eligibility/check', { ...opts, method: 'POST', body }, (res) => parsed(res, checkResponse))

/** A note about an answer, kept only with `consent: true`; it has no field for a profile or a contact detail. */
export const postFeedback = (body: components['schemas']['Feedback'], opts?: Omit<RequestOptions, 'body' | 'method'>) =>
  request('/feedback', { ...opts, method: 'POST', body }, (res) => parsed(res, feedbackStored))

/** /ready answers 503 with the same body while it is not ready: both are a stage, not an error. */
export async function getReady(opts?: RequestOptions): Promise<z.infer<typeof readiness>> {
  try {
    return await getJson('/ready', readiness, opts)
  } catch (e) {
    const stage = e instanceof ApiError && e.kind === 'unavailable' ? readiness.safeParse(e.extra.body) : undefined
    if (stage?.success) return stage.data
    throw e
  }
}

const chatEventSchemas = {
  sources: sourcesEvent,
  escalated: escalatedEvent,
  step: stepEvent,
  answer: answerEvent,
  error: errorEvent,
}
type ChatEventName = keyof typeof chatEventSchemas
export type ChatEvent = { [K in ChatEventName]: { type: K; data: z.infer<(typeof chatEventSchemas)[K]> } }[ChatEventName]

/** Typed /chat/stream events; an unknown event name is skipped, a known one that breaks the contract throws. */
export async function* chatEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  for await (const frame of readSse(body)) {
    if (!Object.prototype.hasOwnProperty.call(chatEventSchemas, frame.event)) continue
    const type = frame.event as ChatEventName
    let data: unknown
    try {
      data = JSON.parse(frame.data)
    } catch {
      data = undefined
    }
    const result = chatEventSchemas[type].safeParse(data)
    if (!result.success) throw new ApiError('bad_response', `The server sent a broken "${type}" event.`)
    yield { type, data: result.data } as ChatEvent
  }
}

/** `onRequestId` gets the answer's `x-request-id` as soon as the headers arrive: the id a note about the answer cites. */
export async function* chatStream(req: components['schemas']['ChatRequest'], { onRequestId, ...opts }: Omit<RequestOptions, 'body'> & { onRequestId?: (id: string) => void } = {}) {
  const res = await request('/chat/stream', { ...opts, method: 'POST', body: req })
  const id = requestIdOf(res)
  if (id) onRequestId?.(id)
  if (!res.body) throw new ApiError('bad_response', 'The server sent an empty stream.')
  let finished = false
  try {
    for await (const event of chatEvents(res.body)) {
      if (event.type === 'answer' || event.type === 'error') finished = true
      yield event
    }
  } catch (e) {
    if (opts.signal?.aborted) throw new ApiError('aborted', 'The request was cancelled.')
    if (e instanceof ApiError) throw e
    if (e instanceof SseError) throw new ApiError('bad_response', UNREADABLE)
    throw new ApiError('network', DROPPED)
  }
  if (!finished) throw new ApiError('network', DROPPED) // closed cleanly but cut short: never a silent half answer
}

const DROPPED = 'The connection dropped before the answer finished.'
