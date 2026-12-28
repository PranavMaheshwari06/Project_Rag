import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { carried } from '../ask/draft'
import { CHAT, CLOSE, FAQ, FULL, HERO, HOW, LINE, NUMBERS, REQUIREMENTS, RESULTS, TRIP } from '../content/home'
import programmes from '../generated/demo/programmes.json'
import answers from '../generated/answers.json'
import home from '../generated/home.json'
import results from '../generated/results.json'
import { place } from '../report/verdict'
import { CITIES } from '../stage/cities'
import type { StageProps } from '../stage/Stage'
import { AnswerText, byPage } from '../ui/Reply'
import { halfStep, KINDS, stepAt } from './FullCheck'
import Home from './Home'
import { TRIPS } from './Journey'
import { day, fill, NUM } from './numbers'
import { count, kindOf, ORDER } from './results'

// the 3D itself is tested in src/stage; here only what the page asks of it
let stage: StageProps
vi.mock('../stage/Stage', () => ({ default: (props: StageProps) => ((stage = props), <div data-testid="stage" />) }))

let watched: { tell: (on: Element) => void; targets: Element[] }[]
let media: string[]
beforeEach(() => {
  watched = []
  media = ['min-height']
  carried.question = ''
  vi.stubGlobal('IntersectionObserver', class {
    me: (typeof watched)[number]
    constructor(callback: (entries: { isIntersecting: boolean; target: Element }[]) => void) {
      this.me = { targets: [], tell: (target) => callback([{ isIntersecting: true, target }]) }
      watched.push(this.me)
    }
    observe(el: Element) { this.me.targets.push(el) }
    disconnect() { this.me.targets = [] }
  })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: media.some((m) => query.includes(m)), addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('innerHeight', 0) // jsdom has no layout: everything stands at 0, so this puts the sections below the screen
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))) // a server that sleeps
  vi.spyOn(Math, 'random').mockReturnValue(0.9) // the cities in their own order
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const come = (el: Element) => act(() => watched.filter((w) => w.targets.includes(el)).forEach((w) => w.tell(el)))
const Where = () => {
  const { pathname, search, state } = useLocation()
  return <output data-testid="where">{JSON.stringify({ pathname, search, state })}</output>
}
const show = () => render(<StrictMode><MemoryRouter><Home /><Where /></MemoryRouter></StrictMode>)
const where = () => JSON.parse(screen.getByTestId('where').textContent!)
const part = (name: string) => within(screen.getByRole('region', { name }))
const turn = (state: 'on' | 'off') => act(() => stage.onStage!(state))

describe('numbers', () => {
  it('are the ones of the generated files', () => {
    const { eligibility: e, refusal: r, retrieval, coverage: c } = results
    const search = retrieval.modes.find((m) => m.name === 'hybrid_rerank')!
    show()
    expect(part(NUMBERS.title).getAllByRole('listitem').map((li) => li.querySelector('b')!.textContent)).toEqual([
      `${e.headline_agreement.agree} of ${e.headline_agreement.total}`,
      `${e.criterion_agreement.agree} of ${e.criterion_agreement.total}`,
      `${Math.round(search.recall_at_5 * 100)}%`,
      `${r.should_decline.refused} of ${r.should_decline.items}`,
    ])
    expect(document.body.textContent).toContain(`The rules of ${c.human} programmes were checked by hand. The other ${c.second_pass} had a second check, but not by hand.`)
    expect(document.body.textContent).toContain(`from ${home.pages} official pages`)
  })

  it('fill every placeholder, and an unknown one stops the page', () => {
    const words = JSON.stringify([HERO, TRIP, CHAT, LINE, HOW, FULL, REQUIREMENTS, NUMBERS, FAQ, CLOSE])
    expect(fill(words)).not.toMatch(/\{\w+\}|undefined|NaN/)
    expect(() => fill('{nothing}')).toThrow('nothing')
    expect(() => fill('{toString}')).toThrow('toString')
  })

  it('the words that count are right: eight cities, eight universities, eight requirements, two things left', () => {
    expect([NUM.universities, CITIES.length, home.requirements.length]).toEqual([8, 8, 8])
    expect(count(KINDS, 'not_met') + count(KINDS, 'you')).toBe(2)
    expect(count(KINDS, 'others')).toBe(2)
    expect(home.requirements.filter((r) => !r.url.includes('tum.de'))).toHaveLength(1) // seven from TUM, one from the visa office
    for (const { uni } of CITIES) expect(FAQ.items[0][1]).toContain(uni.replace(/^University of/, 'the University of'))
  })
})

describe('results', () => {
  it('sorts them as the report does; an unknown one is never shown as met', () => {
    const as = { not_met: 'not_met', you: 'you', others: 'others', meets: 'meets', review: 'others', not_published: 'others' } as const
    for (const rule of [...home.trips.flatMap((t) => t.rules), ...home.requirements]) expect(kindOf(rule), JSON.stringify(rule)).toBe(as[place(rule)!.group])
    expect(kindOf({ verdict: 'new', reason: 'new' })).toBe('others')
  })
})

describe('the way to a city', () => {
  it('starts with two cities and Munich; each choice shows its university, its counted results and the first step', () => {
    media.push('prefers-reduced-motion')
    show()
    const towns = within(screen.getByRole('group', { name: /^Example:/ })).getAllByRole('button')
    expect(towns).toHaveLength(3)
    expect(towns[2].textContent).toBe('Munich')
    for (const town of towns) {
      fireEvent.click(town)
      const trip = TRIPS.find((t) => t.city === town.textContent)!
      const found = document.querySelector('.found')!
      expect(found.querySelector('h2')!.textContent).toBe(trip.university)
      expect([...found.querySelectorAll('.res b')].map((b) => Number(b.textContent))).toEqual(ORDER.map((k) => count(trip.kinds, k)))
      expect(found.querySelector('h3')!.textContent).toBe(TRIP.steps[trip.missing])
      expect(within(found as HTMLElement).getByRole('link').getAttribute('href')).toBe(trip.rule)
      expect(stage.scenes.hero).toEqual({ city: CITIES.findIndex((c) => c.city === trip.city), kinds: trip.kinds, shown: trip.kinds.length })
      expect(document.querySelector('.trip [role=status]')!.textContent).toContain(`${count(trip.kinds, 'meets')} ${RESULTS.meets}`)
    }
  })

  it('has every city it can show, one requirement that is not met in each, and words for it', () => {
    for (const t of TRIPS) {
      expect(t.build).toBeGreaterThanOrEqual(0)
      expect(CITIES[t.build].uni).toBe(programmes[t.slug as keyof typeof programmes].university)
      expect(t.kinds).toContain('not_met')
      expect(TRIP.steps[t.missing]).toBeTruthy()
    }
    expect(TRIPS[TRIPS.length - 1].city).toBe('Munich')
  })

  it('lays one plank after the other up to the gap once it is on the screen, then the rest', () => {
    vi.useFakeTimers()
    show()
    turn('on')
    const laid = () => stage.scenes.hero!.shown
    act(() => vi.advanceTimersByTime(5000))
    expect(laid()).toBe(0) // not on the screen yet
    expect(document.querySelector('.found .res b')!.textContent).toBe('–') // and no number that is not true
    come(document.querySelector('.trip .slot')!)
    act(() => vi.advanceTimersByTime(500))
    expect(laid()).toBe(1)
    expect(document.querySelector('.found .res b')!.textContent).toBe('1')
    for (let i = 0; i < 20; i++) act(() => vi.advanceTimersByTime(900))
    expect(laid()).toBe(stage.scenes.hero!.kinds.length)
  })
})

describe('Ask on the home page', () => {
  it('shows each stored answer, the page of each number and the sentence taken from it', () => {
    show()
    const chat = part(CHAT.title)
    for (const a of answers) {
      const title = CHAT.titles[a.question]
      const button = chat.getByRole('button', { name: title })
      fireEvent.click(button)
      expect(button.getAttribute('aria-pressed')).toBe('true')
      expect(chat.getByRole('heading', { name: title })).toBeTruthy()
      const { text, pages } = byPage(a)
      expect(document.querySelector('.reply')!.textContent!.replace(/\s/g, '')).toBe(text.replace(/\*\*|^\s*\* |[[\]]/gm, '').replace(/\s/g, ''))
      pages.forEach((page, i) => {
        if (pages.length > 1) fireEvent.click(chat.getAllByRole('button', { name: `Source ${i + 1}: ${page.title}` }).pop()!)
        expect(chat.getByRole('link', { name: new RegExp(CHAT.open) }).getAttribute('href')).toBe(page.url)
        expect(CHAT.from[new URL(page.url).hostname]).toBeTruthy()
        expect(chat.getByText(home.said[page.url as keyof typeof home.said])).toBeTruthy()
      })
    }
  })

  it('gives the numbers of one page one number and leaves the words alone; a number without a page stays text', () => {
    const cite = (marker: number, url: string) => ({ marker, url, title: url })
    const got = byPage({ text: 'One [3], [4]. Two [1][3] and [9]. Three [3][9].', citations: [cite(1, 'a'), cite(3, 'b'), cite(4, 'b')] })
    expect(got).toEqual({ text: 'One\u00a0[1]. Two\u00a0[1][2] and [\u20609]. Three\u00a0[1][\u20609].', pages: [{ url: 'b', title: 'b' }, { url: 'a', title: 'a' }] })
  })

  it('carries a question to Ask in memory: nothing is sent, and it is not in the address, the history or any storage', () => {
    show()
    const box = screen.getByRole('textbox', { name: CHAT.own }) as HTMLTextAreaElement
    expect(box.maxLength).toBe(1000)
    fireEvent.change(box, { target: { value: '  my secret question ' } })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(where().pathname).toBe('/')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(carried.question).toBe('my secret question')
    expect(where()).toEqual({ pathname: '/ask', search: '', state: null })
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('secret')
    expect(JSON.stringify(vi.mocked(fetch).mock.calls)).not.toContain('secret')
  })

  it('markup in an answer is shown, never run', () => {
    const evil = '<img src=x onerror=alert(1)>'
    const { container } = render(<AnswerText text={`${evil} **${evil}** [1]\n* ${evil}\n* c [7]\n\nEnd`} pages={[{ url: 'https://x.example/', title: evil }]} onSource={() => {}} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent!.split(evil)).toHaveLength(4)
    expect([...container.firstElementChild!.children].map((el) => el.tagName)).toEqual(['P', 'UL', 'P'])
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['1'])
    expect(container.textContent).toContain('c [7]')
  })
})

describe('the example check for TUM', () => {
  it('has words for every requirement, and shows the quoted sentence and the page of each', () => {
    show()
    const items = [...document.querySelectorAll('.rules > li')]
    expect(items).toHaveLength(home.requirements.length + 1)
    home.requirements.forEach((r, i) => {
      expect(REQUIREMENTS[r.id], r.id).toBeTruthy()
      expect(items[i].querySelector('blockquote')!.textContent).toBe(r.quote)
      expect(items[i].querySelector('a')!.getAttribute('href')).toBe(r.url)
      expect(items[i].querySelector('dd.res')!.textContent).toBe(FULL.results[KINDS[i]] + (REQUIREMENTS[r.id].over && r.margin ? `, ${REQUIREMENTS[r.id].over!(r.margin)}` : ''))
    })
  })

  it('the numbers and dates typed into the words stand in the quoted sentences', () => {
    const quote = (id: string) => home.requirements.find((r) => r.id === id)!.quote
    expect(REQUIREMENTS.blocked_account_first_year.asks[1]).toContain('11,904')
    expect(quote('blocked_account_first_year')).toContain('11,904')
    expect(REQUIREMENTS.deadline_winter.asks[1]).toContain('1 February to 31 May')
    expect(REQUIREMENTS.deadline_winter.todo).toContain('31 May')
    expect(quote('deadline_winter')).toContain('01.02. – 31.05.')
    expect(quote('english')).toContain(String(NUM.asked))
    expect(day('2026-12-01', true)).toBe('1 December 2026')
  })

  it('the keyboard reaches every requirement while the section is pinned, and the page scrolls to it', () => {
    vi.stubGlobal('scrollTo', vi.fn())
    show()
    turn('on')
    const links = [...document.querySelectorAll<HTMLElement>('.rules > li a')]
    expect(links).toHaveLength(home.requirements.length + 1) // the last one opens the example report
    act(() => links[0].focus())
    expect(scrollTo).not.toHaveBeenCalled()
    act(() => links[5].focus())
    expect(scrollTo).toHaveBeenCalledOnce()
    expect(stepAt(halfStep(5.7 / (home.requirements.length + 1.4))).now).toBe(5)
  })

  it('goes through the requirements one by one while the section is pinned, and ends at the result', () => {
    show()
    turn('on')
    const at = () => [...document.querySelectorAll('.rules > li')].findIndex((li) => li.className === 'is-on')
    const scroll = (done: number) => act(() => stage.onScroll!('long', done))
    expect([at(), stage.mark, stage.scenes.long!.kinds.filter((k) => k !== 'open')]).toEqual([0, 0, []])
    scroll(0.5)
    expect(at()).toBe(4)
    expect(stage.scenes.long!.kinds.slice(0, 4)).toEqual(KINDS.slice(0, 4))
    scroll(1)
    expect(at()).toBe(home.requirements.length)
    expect(stage.scenes.long!.kinds).toEqual(KINDS)
    expect(KINDS[stage.mark!]).toBe('not_met')
    expect([stepAt(halfStep(0)), stepAt(halfStep(1))]).toEqual([{ now: 0, laid: 0 }, { now: 8, laid: 8 }])
  })
})

describe('without the scroll effects', () => {
  it.each([
    ['without 3D', () => turn('off')],
    ['with less motion', () => { media.push('prefers-reduced-motion'); cleanup(); show(); turn('on') }],
    ['on a low screen', () => { media = []; cleanup(); show(); turn('on') }],
  ])('%s everything stands in a list and nothing is pinned', (_, change) => {
    show()
    change()
    expect(document.querySelector('.is-pinned, [data-track], .is-on')).toBeNull()
    expect(stage.scenes.long!.kinds).toEqual(KINDS)
    expect(screen.getByText(fill(LINE.still))).toBeTruthy()
  })

  it('a reader who is already there when the 3D arrives keeps the lists', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: -500, bottom: 500, height: 1000, width: 0 } as DOMRect)
    show()
    turn('off') // forgets a visit before
    turn('on')
    expect(document.querySelector('.is-pinned')).toBeNull()
  })

  it('counts without the 3D when that does not come', () => {
    vi.useFakeTimers()
    show()
    for (let i = 0; i < 30; i++) act(() => vi.advanceTimersByTime(900))
    expect(document.querySelector('.is-busy')).toBeNull()
  })

  it('without 3D the way is drawn flat, one bar for each requirement', () => {
    show()
    turn('off')
    expect(document.querySelector('.home')!.className).toContain('is-flat')
    expect(document.querySelectorAll('.strip i')).toHaveLength(stage.scenes.hero!.kinds.length)
  })
})

it('a city leads to Check with its programmes, and to their official pages', () => {
  show()
  const line = part(LINE.title)
  const chosen = CITIES.flatMap((c) => {
    fireEvent.click(line.getByRole('button', { name: new RegExp(c.city) }))
    const links = line.getAllByRole('link')
    const to = new URL(links.pop()!.getAttribute('href')!, 'http://x')
    expect([to.pathname, links.length]).toEqual(['/check', to.searchParams.getAll('programme').length])
    return to.searchParams.getAll('programme')
  })
  expect(chosen).toHaveLength(NUM.programmes)
  expect(new Set(chosen)).toEqual(new Set(Object.keys(programmes)))
})

it('every official page is a real link, and the page asks the server only whether it is awake', () => {
  show()
  const linked = new Set([...document.querySelectorAll('a[href^="https:"]')].map((a) => a.getAttribute('href')))
  for (const url of [...home.tum_pages, ...home.requirements.map((r) => r.url)]) expect(linked).toContain(url)
  const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url))
  expect(urls.length).toBeGreaterThan(0)
  expect(urls.every((u) => u.endsWith('/ready'))).toBe(true)
})

it('the blocks write the number that stands at the middle of the screen', () => {
  show()
  const items = part(NUMBERS.title).getAllByRole('listitem')
  come(items[2])
  expect(stage.scenes.digits).toEqual({ text: fill(NUMBERS.items[2].built) })
})
