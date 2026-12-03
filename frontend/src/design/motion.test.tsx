import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PauseButton, useLoop, usePause, useReducedMotion } from './motion'

// jsdom has no matchMedia: a fake one whose answer the test can flip
let reduce = false
const listeners = new Set<() => void>()
function setReduce(value: boolean) {
  reduce = value
  listeners.forEach((l) => l())
}
beforeEach(() => {
  reduce = false
  listeners.clear()
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('reduce') && reduce
    },
    media: query,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  })) as unknown as typeof window.matchMedia
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useReducedMotion', () => {
  it('follows the system setting, also when it changes', () => {
    const { result } = renderHook(() => useReducedMotion())
    expect(result.current).toBe(false)
    act(() => setReduce(true))
    expect(result.current).toBe(true)
  })

  it('reads the setting on the first render, so nothing animates before it is known', () => {
    reduce = true
    const seen: boolean[] = []
    renderHook(() => seen.push(useReducedMotion()))
    expect(seen[0]).toBe(true)
  })

  it('treats a browser without matchMedia as motion allowed', () => {
    // @ts-expect-error simulate an old browser
    delete window.matchMedia
    expect(renderHook(() => useReducedMotion()).result.current).toBe(false)
  })
})

describe('useLoop', () => {
  it('ticks while running and stops when paused', () => {
    vi.useFakeTimers()
    const tick = vi.fn()
    const { rerender } = renderHook(({ paused }) => useLoop(tick, 1000, paused), { initialProps: { paused: false } })
    act(() => vi.advanceTimersByTime(3000))
    expect(tick).toHaveBeenCalledTimes(3)
    rerender({ paused: true })
    act(() => vi.advanceTimersByTime(3000))
    expect(tick).toHaveBeenCalledTimes(3)
  })

  it('never ticks with reduced motion', () => {
    vi.useFakeTimers()
    reduce = true
    const tick = vi.fn()
    renderHook(() => useLoop(tick, 1000))
    act(() => vi.advanceTimersByTime(5000))
    expect(tick).not.toHaveBeenCalled()
  })

  it('stops on unmount and uses the newest callback without restarting the timer', () => {
    vi.useFakeTimers()
    const first = vi.fn()
    const second = vi.fn()
    const { rerender, unmount } = renderHook(({ cb }) => useLoop(cb, 1000), { initialProps: { cb: first } })
    act(() => vi.advanceTimersByTime(600))
    rerender({ cb: second })
    act(() => vi.advanceTimersByTime(400))
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    unmount()
    act(() => vi.advanceTimersByTime(5000))
    expect(second).toHaveBeenCalledTimes(1)
  })
})

describe('usePause and PauseButton', () => {
  it('toggles, and the button says its state through aria-pressed, never "Play"', () => {
    function Demo() {
      const [paused, toggle] = usePause()
      return (
        <div data-testid="box" className={paused ? 'is-paused' : ''}>
          <PauseButton paused={paused} onToggle={toggle} />
        </div>
      )
    }
    render(<Demo />)
    const button = screen.getByRole('button', { name: 'Pause motion' })
    expect(button.getAttribute('aria-pressed')).toBe('false')
    act(() => button.click())
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('box').className).toBe('is-paused')
    expect(screen.queryByRole('button', { name: /play|replay/i })).toBeNull()
  })
})
