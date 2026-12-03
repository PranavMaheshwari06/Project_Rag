// Is the API ready? Polls /ready (B4 stages) for the screens that need the server. The Waking screen shows only
// when the answer has not been "ready" within GRACE_MS, so a warm server never flashes it (plan section 3).
import { useEffect, useState } from 'react'
import { getReady } from '../api/client'

/** 'asleep' covers every non-answer: network error, timeout, a 503 from a proxy in front of a sleeping host */
export type Stage = 'asleep' | 'starting' | 'loading_models' | 'ready' | 'failed'

export const GRACE_MS = 800
const BACKOFF_MS = [1000, 2000, 5000] // then 5 s for good: no retry storm while the host boots
const POLL_TIMEOUT_MS = 10_000 // a sleeping host may hold the request; the next poll tries again

// once ready, this tab does not show Waking again; if the server sleeps later (a tab left open for hours), the screens
// show their own request errors until a reload
let readySeen = false
/** for tests */
export const forgetReady = () => {
  readySeen = false
}

/** `since` is when the wait began (epoch ms), for the elapsed time on the Waking screen */
export function useServerReady(): { stage: Stage; show: boolean; since: number; retry: () => void } {
  const [since, setSince] = useState(Date.now)
  const [stage, setStage] = useState<Stage>(() => (readySeen ? 'ready' : 'asleep'))
  const [show, setShow] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (readySeen) return
    const stop = new AbortController()
    let tries = 0
    let next: ReturnType<typeof setTimeout> | undefined
    const grace = setTimeout(() => setShow(true), GRACE_MS)

    const poll = async () => {
      let now: Stage | undefined
      try {
        const r = await getReady({ signal: stop.signal, timeoutMs: POLL_TIMEOUT_MS })
        now = r.ready ? 'ready' : r.stage === 'ready' ? 'starting' : r.stage
      } catch {
        // no answer: not up yet; a server already past "asleep" keeps its last stage (the steps never go backwards)
      }
      if (stop.signal.aborted) return
      if (now === 'ready') {
        readySeen = true
        clearTimeout(grace)
      }
      if (now) setStage(now)
      if (now !== 'ready' && now !== 'failed') next = setTimeout(poll, BACKOFF_MS[Math.min(tries++, BACKOFF_MS.length - 1)])
    }
    void poll()
    return () => {
      stop.abort()
      clearTimeout(grace)
      clearTimeout(next)
    }
  }, [attempt])

  const retry = () => {
    setStage('asleep')
    setSince(Date.now())
    setAttempt((n) => n + 1)
  }
  return { stage, show, since, retry }
}
