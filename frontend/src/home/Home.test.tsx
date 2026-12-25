import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import results from '../generated/results.json'
import { carried } from '../ask/draft'
import { bridge, CHAT, EXAMPLE_BRIDGES, HERO, NUMBERS, PATH, tidy, TOWNS } from '../content/home'
import answers from '../generated/answers.json'
import type { SceneProps } from '../scene/Scene'
import { AnswerText, StoredAnswer } from './Chat'
import Home, { CountUp, STEP_MS } from './Home'
import { fill, NUM } from './numbers'

// the 3D itself is tested in src/scene; here only what the page asks of it
let scene: SceneProps
let mounted = 0
vi.mock('../scene/Scene', async () => {
  const { useEffect } = await import('react')
  return {
    StillPicture: () => <img alt="" data-testid="still" />,
    default: (props: SceneProps) => {
      scene = props
      useEffect(() => void mounted++, [])
      return <div data-testid="scene"><button>Turn</button></div>
    },
  }
})

let watched: { tell: (on: Element, ratio?: number) => void; targets: Element[] }[]
let reduce: boolean
beforeEach(() => {
  watched = []
  reduce = false
  mounted = 0
  carried.question = ''
  vi.stubGlobal('IntersectionObserver', class {
    me: (typeof watched)[number]
    constructor(callback: (entries: { isIntersecting: boolean; intersectionRatio: number; target: Element }[]) => void) {
      this.me = { targets: [], tell: (target, intersectionRatio = 1) => callback([{ isIntersecting: intersectionRatio > 0, intersectionRatio, target }]) }
      watched.push(this.me)
    }
    observe(el: Element) { this.me.targets.push(el) }
    disconnect() { this.me.targets = [] }
  })
  vi.stubGlobal('matchMedia', () => ({ matches: reduce, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('fetch', vi.fn())
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const come = (selector: string, ratio = 1) => act(() => {
  const el = document.querySelector(selector)!
  watched.filter((w) => w.targets.includes(el)).forEach((w) => w.tell(el, ratio))
})

const Where = () => {
  const { pathname, search, state } = useLocation()
  return <output data-testid="where">{JSON.stringify({ pathname, search, state })}</output>
}
const show = () => render(<MemoryRouter><Home /><Where /></MemoryRouter>)
const where = () => JSON.parse(screen.getByTestId('where').textContent!)
const steps = () => PATH.steps.map((s) => screen.getByRole('button', { name: new RegExp(s.title) }))
const pressed = () => steps().findIndex((b) => b.getAttribute('aria-pressed') === 'true')

describe('numbers', () => {
  it('are the ones of the results file', () => {
    show()
    const numbers = within(screen.getByRole('region', { name: NUMBERS.title })).getAllByRole('listitem')
    const { eligibility: e, refusal: r, retrieval, coverage: c } = results
    const search = retrieval.modes.find((m) => m.name === 'hybrid_rerank')!
    const final = numbers.map((li) => li.querySelector('.sr-only')!.textContent)
    expect(final).toEqual([e.headline_agreement.agree, e.criterion_agreement.agree, Math.round(search.recall_at_5 * 100), r.should_decline.refused].map(String))
    expect(numbers.map((li) => li.querySelector('small')!.textContent)).toEqual([`of ${e.headline_agreement.total}`, `of ${e.criterion_agreement.total}`, '%', `of ${r.should_decline.items}`])
    expect(screen.getByText(new RegExp(`requirements of ${c.human} programmes are checked by hand. The other ${c.second_pass} had a second check, but not by hand`))).toBeTruthy()
    expect(screen.getByRole('heading', { name: `${c.universities} universities, ${c.programmes} programmes` })).toBeTruthy()
  })

  it('fill every placeholder, and an unknown one stops the page', () => {
    for (const text of [HERO.text, TOWNS.title, NUMBERS.note, ...NUMBERS.items.flatMap((n) => [n.of, n.text])]) expect(fill(text)).not.toMatch(/[{}]|undefined/)
    expect(() => fill('{nothing}')).toThrow('nothing')
    expect(() => fill('{toString}')).toThrow('toString')
  })

  it('count up once when seen; the final value is there for screen readers all the time', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    const { container } = render(<CountUp to={43} />)
    const seen = () => container.querySelector('[aria-hidden]')!.textContent
    expect([container.querySelector('.sr-only')!.textContent, seen()]).toEqual(['43', '0'])
    await come('[aria-hidden]')
    act(() => vi.advanceTimersByTime(400))
    expect(Number(seen())).toBeGreaterThan(0)
    expect(Number(seen())).toBeLessThan(43)
    act(() => vi.advanceTimersByTime(2000))
    expect(seen()).toBe('43')
    expect(watched.every((w) => !w.targets.length)).toBe(true)
  })

  it.each([['with less motion', () => { reduce = true }], ['in an old browser', () => vi.stubGlobal('IntersectionObserver', undefined)]])('do not move %s', (_, setUp) => {
    setUp()
    const { container } = render(<CountUp to={43} />)
    expect(container.querySelector('[aria-hidden]')!.textContent).toBe('43')
  })
})

describe('the scene', () => {
  it('is one scene that moves to the four steps and back; the first picture never stays empty', async () => {
    render(<StrictMode><MemoryRouter><Home /></MemoryRouter></StrictMode>)
    const before = mounted
    const canvas = screen.getByTestId('scene')
    expect(document.querySelector('.home-hero-scene')!.contains(canvas)).toBe(true)
    expect(scene).toMatchObject({ bridges: EXAMPLE_BRIDGES })
    expect(scene.selected).toBeUndefined()

    await come('.home-path-scene')
    expect(document.querySelector('.home-path-scene')!.contains(canvas)).toBe(true)
    expect(document.querySelector('.home-hero-scene')!.contains(screen.getByTestId('still'))).toBe(true)
    expect(scene).toMatchObject({ selected: 'path', view: 'lane' })
    expect(scene.onPick).toBeUndefined()

    await come('.home-hero-scene')
    expect(document.querySelector('.home-hero-scene')!.contains(canvas)).toBe(true)
    expect(screen.queryByTestId('still')).toBeNull()
    expect(screen.getByTestId('scene')).toBe(canvas)
    expect(mounted).toBe(before)
  })

  const act1 = async () => {
    vi.useFakeTimers()
    show()
    act(() => scene.onStage!('on'))
    await come('.home-path-scene')
  }
  const wait = (n = 1) => { for (let i = 0; i < n; i++) act(() => vi.advanceTimersByTime(STEP_MS)) }
  const kinds = () => scene.bridges[0].planks.map((p) => p.kind)

  it('acts out the four steps once', async () => {
    await act1()
    expect(pressed()).toBe(0)
    wait()
    expect(pressed()).toBe(1)
    expect(kinds()).toEqual(PATH.steps[1].planks)
    wait(5)
    expect(pressed()).toBe(3)
    await come('.home-hero-scene')
    await come('.home-path-scene')
    wait(2)
    expect(pressed()).toBe(3)
  })

  it('stops when a step is chosen', async () => {
    await act1()
    fireEvent.click(steps()[2])
    expect(kinds()).toEqual(PATH.steps[2].planks)
    wait(3)
    expect(pressed()).toBe(2)
  })

  it('stops when the keyboard gets there', async () => {
    await act1()
    act(() => steps()[0].focus())
    wait(3)
    expect(pressed()).toBe(0)
  })

  it('a corner of it on the screen does not move the scene', async () => {
    show()
    await come('.home-path-scene', 0.1)
    expect(document.querySelector('.home-hero-scene')!.contains(screen.getByTestId('scene'))).toBe(true)
    await come('.home-path-scene')
    await come('.home-hero-scene', 0.1)
    expect(document.querySelector('.home-path-scene')!.contains(screen.getByTestId('scene'))).toBe(true)
  })

  it('keeps the focus on a button of the scene when it moves', async () => {
    show()
    const turn = screen.getByRole('button', { name: 'Turn' })
    turn.focus()
    await come('.home-path-scene')
    expect(document.activeElement).toBe(turn)
  })

  it.each([
    ['the 3D is still being built', () => act(() => scene.onStage!('waiting'))],
    ['the reader is back at the top', () => come('.home-hero-scene')],
    ['the reader has scrolled past it', () => come('.home-path-scene', 0.1)],
  ])('does not play while %s', async (_, change) => {
    await act1()
    await change()
    wait(3)
    expect(pressed()).toBe(0)
  })

  it('does not play with less motion; a step can still be chosen', async () => {
    reduce = true
    await act1()
    wait(3)
    expect(pressed()).toBe(0)
    fireEvent.click(steps()[3])
    expect(pressed()).toBe(3)
  })

  it('without 3D the picture stays, and the steps are plain text in a list', async () => {
    show()
    await come('.home-path-scene')
    act(() => scene.onStage!('off'))
    expect(document.querySelector('.home-hero-scene')!.contains(screen.getByTestId('scene'))).toBe(true)
    expect(scene.view).toBeUndefined()
    expect(document.querySelector('.home-path-scene')).toBeNull()
    expect(screen.queryByRole('button', { name: new RegExp(PATH.steps[0].title) })).toBeNull()
    for (const s of PATH.steps) expect(screen.getByText(s.text)).toBeTruthy()
  })

  it('a click on a bridge opens the example report', () => {
    show()
    act(() => scene.onPick!('TUM'))
    expect(where().pathname).toBe('/example')
  })

  it('the example bridges have at least one plank of a known kind each', () => {
    expect(EXAMPLE_BRIDGES.every((b) => b.planks.length && b.planks.every((p) => p.kind))).toBe(true)
    expect(bridge('X', ['X', 'Y'], '').planks).toEqual([])
  })
})

describe('the question box', () => {
  it('carries the question to Ask in memory: nothing is sent, and it is not in the address, the history or any storage', () => {
    show()
    const box = screen.getByRole('textbox', { name: 'Your question' }) as HTMLInputElement
    expect(box.maxLength).toBe(1000)
    fireEvent.change(box, { target: { value: '  my secret question ' } })
    fireEvent.submit(box.form!)
    expect(carried.question).toBe('my secret question')
    expect(where()).toEqual({ pathname: '/ask', search: '', state: null })
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('secret')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows a stored answer and the others on request, without a request', () => {
    show()
    const chat = within(screen.getByRole('region', { name: CHAT.title }))
    const question = () => document.querySelector('.sheet-question')!.textContent
    expect(question()).toBe('APS fee India for graduates, is it refundable?')
    for (const a of answers) {
      const button = chat.getByRole('button', { name: tidy(a.question) })
      fireEvent.click(button)
      expect(question()).toBe(tidy(a.question))
      expect(button.getAttribute('aria-pressed')).toBe('true')
      expect(chat.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(a.citations.map((c) => c.url))
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('a number in the answer marks its source and moves the keyboard there', () => {
    show()
    fireEvent.click(screen.getAllByRole('button', { name: 'Source 4' })[0])
    const source = document.querySelector('[data-marker="4"]')!
    expect(source.getAttribute('aria-current')).toBe('true')
    expect(document.activeElement).toBe(source)
    expect(document.querySelectorAll('.sources [aria-current]')).toHaveLength(1)
  })
})

describe('answers are text', () => {
  const evil = '<img src=x onerror=alert(1)>'
  it('markup in a question, an answer or a source is shown, never run; an unknown address is no link', () => {
    render(<StoredAnswer answer={{ question: evil, text: `${evil} **${evil}** [1]\n* ${evil}`, citations: [
      { marker: 1, url: 'javascript:alert(1)', title: evil, section: evil }, { marker: 2, url: 'https://not-in-the-registry.example/', title: 'Elsewhere', section: '' },
    ] }} />)
    expect(document.querySelector('img')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(document.body.textContent!.split(evil)).toHaveLength(7)
  })

  it('shows paragraphs, lists, bold and numbers; a number without a source stays text', () => {
    const { container } = render(<AnswerText text={'One [1], [2].\n\n* **a** b\n* c [7]\n\nEnd'} markers={[1, 2]} onMark={() => {}} />)
    expect([...container.children].map((el) => el.tagName)).toEqual(['P', 'UL', 'P'])
    expect(container.querySelectorAll('li')).toHaveLength(2)
    expect(container.querySelector('strong')!.textContent).toBe('a')
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['1', '2'])
    expect(container.textContent).toBe('One12.a bc [7]End')
  })
})

it('a university leads to its own programmes', () => {
  show()
  const signs = within(screen.getByRole('region', { name: fill(TOWNS.title) })).getAllByRole('link')
  expect(signs).toHaveLength(NUM.universities)
  const chosen = signs.flatMap((a) => new URL(a.getAttribute('href')!, 'http://x').searchParams.getAll('programme'))
  expect(new Set(chosen).size).toBe(NUM.programmes)
  expect(signs[0].textContent).toBe('KIT2 programmes')
})
