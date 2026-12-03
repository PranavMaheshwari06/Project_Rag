// Motion hooks. The keyframes and m-* classes are in motion.css; these decide when JS-driven sequences run.
import { useEffect, useReducer, useRef, useSyncExternalStore } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'
const media = () => (typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null)
const subscribe = (onChange: () => void) => {
  const m = media()
  m?.addEventListener('change', onChange)
  return () => m?.removeEventListener('change', onChange)
}
const read = () => media()?.matches ?? false

/** True when the visitor asked for less motion; read on the first render and kept in sync. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, read, () => false)
}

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
