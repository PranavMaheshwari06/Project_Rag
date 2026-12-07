// The countdown behind "Ask again in 30 s": right from the first render that has the time, and down to 0.
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useCountdown } from './useCountdown'

afterEach(() => vi.useRealTimers())

it('shows the whole wait at once, then counts down to 0', () => {
  vi.useFakeTimers()
  const seen: number[] = []
  const { rerender } = renderHook(({ until }: { until?: number }) => seen.push(useCountdown(until)), {
    initialProps: { until: undefined as number | undefined },
  })
  seen.length = 0
  rerender({ until: Date.now() + 3000 })
  expect(seen[0]).toBe(3)
  act(() => void vi.advanceTimersByTime(3000))
  expect(seen[seen.length - 1]).toBe(0)
})
