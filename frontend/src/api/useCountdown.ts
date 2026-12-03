import { useEffect, useState } from 'react'

const secondsLeft = (until: number | undefined) => (until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0)

/** Whole seconds until `until` (epoch ms, e.g. ApiError.retryAt), ticking down to 0; a new time restarts it. */
export function useCountdown(until: number | undefined): number {
  const [left, setLeft] = useState(() => secondsLeft(until))
  useEffect(() => {
    setLeft(secondsLeft(until))
    if (!until) return
    const id = setInterval(() => {
      const s = secondsLeft(until)
      setLeft(s)
      if (s === 0) clearInterval(id)
    }, 250)
    return () => clearInterval(id)
  }, [until])
  return left
}
