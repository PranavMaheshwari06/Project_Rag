import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { carried } from '../ask/draft'
import { CITIES } from '../stage/cities'
import type { StageProps } from '../stage/Stage'
import { forgetReady, GRACE_MS } from './useServerReady'
import Waking, { DREAMS, NeedsServer, OPEN_MS } from './Waking'

// the 3D itself is tested in src/stage; here only what the screen asks of it
let stage: StageProps
vi.mock('../stage/Stage', () => ({ default: (props: StageProps) => ((stage = props), null) }))

beforeEach(() => {
  forgetReady()
  carried.question = ''
  vi.stubGlobal('scrollTo', vi.fn()) // jsdom has none
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const show = (stage: Parameters<typeof Waking>[0]['stage'], onRetry = () => {}, to = 'Check') =>
  render(<MemoryRouter><Waking stage={stage} to={to} since={Date.now()} onRetry={onRetry} /></MemoryRouter>)

const steps = () =>
  within(screen.getByRole('list', { name: 'Start-up progress' }))
    .getAllByRole('listitem')
    .map((li) => [li.querySelector('b')?.textContent, li.getAttribute('aria-current') === 'step', li.dataset.at])

describe('Waking screen', () => {
  it('shows the real stage as the current step, at night', () => {
    show('loading_models')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('One moment.\nWe are waking up.')
    expect(steps()).toEqual([
      ['Waking the server', false, 'done'],
      ['Starting the service', false, 'done'],
      ['Loading the search models', true, 'now'],
      ['Ready', false, undefined],
    ])
    expect(stage.scenes.wake).toEqual({ at: 2, stop: false, city: DREAMS[0] })
    expect(document.querySelector('.waking')!.className).toContain('night')
  })

  it('the 3D finds its place inside the page', () => {
    show('asleep')
    expect(stage.page.current!.querySelector('[data-scene=wake] [data-slot]')).toBeTruthy()
  })

  it('asleep is step 1; the example report is offered while waiting', () => {
    show('asleep')
    expect(steps()[0]).toEqual(['Waking the server', true, 'now'])
    expect(screen.getByRole('link', { name: 'See an example report' }).getAttribute('href')).toBe('/example')
    expect(screen.queryByRole('textbox')).toBeNull() // Check carries no question
  })

  it('when ready, every step is done, it is morning, and it says what opens', () => {
    show('ready')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Good morning.\nCheck opens now.')
    expect(steps().every(([, current, at]) => !current && at === 'done')).toBe(true)
    expect(screen.getByRole('status').textContent).toContain('Check opens now.')
    expect(document.querySelector('.waking')!.className).not.toContain('night')
    expect(stage.scenes.wake!.at).toBe(4)
  })

  it('a failed start says so and offers a retry', () => {
    const onRetry = vi.fn()
    show('failed', onRetry)
    expect(screen.getByRole('alert').textContent).toContain('did not start')
    expect(steps().some(([, current]) => current)).toBe(false)
    expect(steps()[2][2]).toBe('stop')
    expect(stage.scenes.wake!.stop).toBe(true)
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

  const cities = () => {
    vi.useFakeTimers()
    show('loading_models')
    return Array.from({ length: 8 }, () => {
      const { city } = stage.scenes.wake!
      expect(document.querySelector('.waking-dream p')!.textContent).toBe(`Dreaming of ${CITIES[city].city} and ${CITIES[city].sight}.`)
      act(() => vi.advanceTimersByTime(3000))
      return CITIES[city].city
    })
  }
  it('dreams of five cities, each once', () => expect(cities()).toEqual(['Munich', 'Berlin', 'Stuttgart', 'Dresden', 'Aachen', 'Aachen', 'Aachen', 'Aachen']))
  it('with less motion the dream stays at the first', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    expect(new Set(cities())).toEqual(new Set(['Munich']))
  })

  it('without 3D the city of the dream is drawn flat', () => {
    show('starting')
    expect(document.querySelector('.sight')).toBeNull()
    act(() => stage.onStage!('off'))
    expect(document.querySelector('.sight')).toBeTruthy()
  })
})

const ok = (stage: string, ready = stage === 'ready') =>
  new Response(JSON.stringify({ ready, stage }), { status: ready ? 200 : 503 })

describe('NeedsServer', () => {
  const gate = (to = 'Check') =>
    render(
      <MemoryRouter>
        <main id="main" tabIndex={-1}>
          <NeedsServer to={to}>
            <h1>The form</h1>
          </NeedsServer>
        </main>
      </MemoryRouter>,
    )
  const cold = async (to?: string) => {
    vi.useFakeTimers()
    const answers = [ok('starting'), ok('ready')]
    vi.stubGlobal('fetch', vi.fn(async () => answers.shift() ?? ok('ready')))
    gate(to)
    await act(() => vi.advanceTimersByTimeAsync(GRACE_MS))
  }

  it('a warm server goes straight to the screen', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok('ready')))
    gate()
    expect(screen.queryByRole('heading')).toBeNull() // nothing at all before the answer: no flash
    expect((await screen.findByRole('heading')).textContent).toBe('The form')
  })

  it('a cold server shows the start-up screen after 800 ms, says good morning, then opens the screen by itself with the focus on it', async () => {
    await cold()
    expect(screen.getByRole('heading').textContent).toContain('We are waking up.')
    await act(() => vi.advanceTimersByTimeAsync(1000 - GRACE_MS))
    expect(screen.getByRole('heading').textContent).toContain('Good morning.')
    expect(screen.queryByRole('button')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(OPEN_MS - 1))
    expect(screen.getByRole('heading').textContent).toContain('Good morning.')
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.getByRole('heading').textContent).toBe('The form')
    expect(document.activeElement).toBe(screen.getByRole('main'))
  })

  it('does not open while the reader is typing: the time starts again with each key', async () => {
    await cold('Ask')
    await act(() => vi.advanceTimersByTimeAsync(1000 - GRACE_MS))
    for (const value of ['Do', 'Do I', 'Do I need']) {
      await act(() => vi.advanceTimersByTimeAsync(OPEN_MS - 100))
      fireEvent.change(screen.getByRole('textbox'), { target: { value } })
    }
    await act(() => vi.advanceTimersByTimeAsync(OPEN_MS - 1))
    expect(screen.getByRole('heading').textContent).toContain('Good morning.')
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.getByRole('heading').textContent).toBe('The form')
    expect(carried.question).toBe('Do I need')
  })

  it('a retry keeps the keyboard on the page', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => ok('failed')))
    gate()
    await act(() => vi.advanceTimersByTimeAsync(GRACE_MS))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(document.activeElement).toBe(screen.getByRole('main'))
  })

  it('keeps a question for Ask, also one written while waiting, in memory only', async () => {
    carried.question = 'Is my zebra diploma enough?'
    await cold('Ask')
    const box = screen.getByRole('textbox', { name: 'Your question waits here' }) as HTMLTextAreaElement
    expect([box.value, box.maxLength]).toEqual(['Is my zebra diploma enough?', 1000])
    fireEvent.change(box, { target: { value: 'And my zebra grades?' } })
    await act(() => vi.advanceTimersByTimeAsync(1000 - GRACE_MS))
    await act(() => vi.advanceTimersByTimeAsync(OPEN_MS))
    expect(screen.getByRole('heading').textContent).toBe('The form')
    expect(carried.question).toBe('And my zebra grades?')
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href, vi.mocked(fetch).mock.calls])).not.toContain('zebra')
  })
})
