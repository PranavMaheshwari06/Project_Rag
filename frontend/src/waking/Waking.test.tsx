import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetReady, GRACE_MS } from './useServerReady'
import Waking, { NeedsServer } from './Waking'

beforeEach(forgetReady)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const show = (stage: Parameters<typeof Waking>[0]['stage'], handlers: { onContinue?: () => void; onRetry?: () => void } = {}) =>
  render(
    <MemoryRouter>
      <Waking stage={stage} to="Check" since={Date.now()} onContinue={handlers.onContinue ?? (() => {})} onRetry={handlers.onRetry ?? (() => {})} />
    </MemoryRouter>,
  )

const steps = () =>
  within(screen.getByRole('list', { name: 'Start-up progress' }))
    .getAllByRole('listitem')
    .map((li) => [li.querySelector('strong')?.textContent, li.getAttribute('aria-current') === 'step', li.dataset.done === 'true'])

describe('Waking screen', () => {
  it('shows the real stage as the current step', () => {
    show('loading_models')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Starting up. This takes a moment.')
    expect(screen.getByText('Start-up · step 3 of 4')).toBeTruthy()
    expect(steps()).toEqual([
      ['Waking the server', false, true],
      ['Starting the service', false, true],
      ['Loading the search models', true, false],
      ['Ready', false, false],
    ])
    expect(screen.queryByRole('button', { name: /Continue/ })).toBeNull()
  })

  it('asleep is step 1', () => {
    show('asleep')
    expect(screen.getByText('Start-up · step 1 of 4')).toBeTruthy()
    expect(steps()[0]).toEqual(['Waking the server', true, false])
  })

  it('offers the example report and the tracker while waiting', () => {
    show('starting')
    expect(screen.getByRole('link', { name: 'See an example report' }).getAttribute('href')).toBe('/example')
    expect(screen.getByRole('link', { name: 'Open your tracker' }).getAttribute('href')).toBe('/tracker')
  })

  it('when ready, every step is done and Continue goes on', () => {
    const onContinue = vi.fn()
    show('ready', { onContinue })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ready. You can start now.')
    expect(steps().every(([, current, done]) => !current && done)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Check' }))
    expect(onContinue).toHaveBeenCalledOnce()
  })

  it('a failed start says so and offers a retry, not a spinner', () => {
    const onRetry = vi.fn()
    show('failed', { onRetry })
    expect(screen.getByRole('alert').textContent).toContain('could not start')
    expect(steps().some(([, current]) => current)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('announces the stage, not every second', () => {
    vi.useFakeTimers()
    show('starting')
    const live = screen.getByRole('status')
    expect(live.textContent).toBe('Starting the service')
    act(() => vi.advanceTimersByTime(3000))
    expect(live.textContent).toBe('Starting the service')
    expect(screen.getByText('3 s so far')).toBeTruthy()
  })
})

const ok = (stage: string, ready = stage === 'ready') =>
  new Response(JSON.stringify({ ready, stage }), { status: ready ? 200 : 503 })

describe('NeedsServer', () => {
  const gate = () =>
    render(
      <MemoryRouter>
        <NeedsServer to="Check">
          <h1>The form</h1>
        </NeedsServer>
      </MemoryRouter>,
    )

  it('a warm server goes straight to the screen', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok('ready')))
    gate()
    expect(screen.queryByRole('heading')).toBeNull() // nothing at all before the answer: no flash
    expect((await screen.findByRole('heading')).textContent).toBe('The form')
  })

  it('a cold server shows Waking after 800 ms, then the screen on Continue', async () => {
    vi.useFakeTimers()
    const answers = [ok('starting'), ok('ready')]
    vi.stubGlobal('fetch', vi.fn(async () => answers.shift() ?? ok('ready')))
    gate()
    await act(() => vi.advanceTimersByTimeAsync(GRACE_MS))
    expect(screen.getByRole('heading').textContent).toBe('Starting up. This takes a moment.')
    await act(() => vi.advanceTimersByTimeAsync(1000))
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Check' }))
    expect(screen.getByRole('heading').textContent).toBe('The form')
  })
})
