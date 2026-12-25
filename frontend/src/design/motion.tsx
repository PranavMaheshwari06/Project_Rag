// Motion hooks. The keyframes and m-* classes are in motion.css; these decide when JS-driven sequences run.
import { useCallback, useEffect, useReducer, useRef, useSyncExternalStore } from 'react'

const media = (query: string) => (typeof window.matchMedia === 'function' ? window.matchMedia(query) : null)

/** Whether a media query matches; read on the first render and kept in sync. False where the browser cannot tell. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const m = media(query)
      m?.addEventListener('change', onChange)
      return () => m?.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => media(query)?.matches ?? false, () => false)
}

/** True when the visitor asked for less motion. */
export const useReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)')

/** Calls onTick every `ms` for an explanatory loop; never with reduced motion, not while paused, stops on unmount. */
export function useLoop(onTick: () => void, ms: number, paused = false): void {
  const reduced = useReducedMotion()
  const tick = useRef(onTick)
  useEffect(() => {
    tick.current = onTick
  })
  useEffect(() => {
    if (reduced || paused) return
    const id = setInterval(() => tick.current(), ms)
    return () => clearInterval(id)
  }, [ms, paused, reduced])
}

/** State for the Pause control that every explanatory loop needs (WCAG 2.2.2). Put `is-paused` on the loop's root. */
export function usePause(): [boolean, () => void] {
  // dispatch is stable across renders
  return useReducer((p: boolean) => !p, false)
}

/** The Pause control: one fixed label, state in aria-pressed (standing rule: no Play or Replay buttons). */
export function PauseButton({ paused, onToggle }: { paused: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="btn btn-ghost btn-sm" aria-pressed={paused} onClick={onToggle}>
      Pause motion
    </button>
  )
}
