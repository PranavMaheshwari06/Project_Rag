import { useEffect, useState } from 'react'

const secondsLeft = (until: number | undefined) => (until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0)

/** Whole seconds until `until` (epoch ms, e.g. ApiError.retryAt), ticking down to 0; a new time restarts it. */
export function useCountdown(until: number | undefined): number {
  // read while rendering, so the first render with a new time already shows it; the timer only asks for another render
  const [, tick] = useState(0)
  useEffect(() => {
    if (!until) return
    const id = setInterval(() => {
      tick((n) => n + 1)
      if (secondsLeft(until) === 0) clearInterval(id)
    }, 250)
    return () => clearInterval(id)
  }, [until])
  return secondsLeft(until)
}
