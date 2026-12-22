// What Ask says about written answers, on the states GET /quota can send (api/limits.py).
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Quota from './Quota'

let fetchMock: ReturnType<typeof vi.fn>
const reply = (state: string, left: number, retry_after_s = 0) =>
  fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ state, left, limit: 3, retry_after_s })))

beforeEach(() => {
  vi.useFakeTimers()
  fetchMock = vi.fn(async () => new Response('{}', { status: 500 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const show = async (busy = false) => {
  const view = render(<Quota busy={busy} />)
  await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
  return view
}
const text = () => screen.queryByTestId('quota')?.textContent ?? null

it.each([
  ['ok', 2, 0, '2 of 3 written answers left today. Eligibility checks do not use them.'],
  ['minute', 2, 40, 'The next written answer is ready in 40 s. Until then you get passages quoted from official pages.'],
  ['used_up', 0, 22_320, 'You have used today’s written answers. You still get passages quoted from official pages. Written answers return in 6 h 12 min.'],
  ['everyone', 0, 90, 'Written answers are used up for today for all visitors. Passages quoted from official pages still work.'],
])('says what the server counted: %s', async (state, left, wait, expected) => {
  reply(state, left, wait)
  await show()
  expect(text()).toBe(expected)
})

it.each(['off', 'broken'])('says nothing when there is nothing to count: %s', async (state) => {
  if (state === 'off') reply('off', 0)
  await show()
  expect(text()).toBeNull()
})

it('asks again when an answer is done and when the wait is over', async () => {
  reply('ok', 3)
  const view = await show()
  view.rerender(<Quota busy />)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  reply('minute', 2, 5)
  view.rerender(<Quota busy={false} />)
  await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
  expect(text()).toContain('ready in 5 s')
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ state: 'ok', left: 2, limit: 3, retry_after_s: 0 })))
  await act(async () => void (await vi.advanceTimersByTimeAsync(5500)))
  expect(text()).toContain('2 of 3 written answers left')
})
