// The Ask screen on the transcripts the real /chat/stream route wrote (frontend/fixtures/chat).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Ask from './Ask'
import { carried } from './draft'
import { RESULT_KEY } from '../check/form'
import demo from '../generated/demo/india-cs.json'
import { STORAGE_KEY } from './turns'

const transcripts = import.meta.glob('../../fixtures/chat/*.sse', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const sse = (name: string) => transcripts[`../../fixtures/chat/${name}.sse`]
const stream = (text: string) => new Response(text, { headers: { 'content-type': 'text/event-stream' } })

const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
/** A response the test feeds frame by frame; the signal cancels it, as fetch does. */
function live(signal: AbortSignal) {
  let c!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x) })
  signal.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')))
  return {
    res: new Response(body),
    send: (text: string) => act(async () => c.enqueue(new TextEncoder().encode(text))),
  }
}

let fetchMock: ReturnType<typeof vi.fn>
const respond = (...names: string[]) => {
  for (const n of names) fetchMock.mockImplementationOnce(async () => stream(sse(n)))
}

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response('{}', { status: 500 }))
  // the count of written answers is asked on the side (Quota.test.tsx): it is not one of a test's own requests
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url.endsWith('/quota') ? Promise.resolve(new Response('{}', { status: 500 })) : fetchMock(url, init)))
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const show = () =>
  render(
    <StrictMode>
      <MemoryRouter>
        <Ask />
      </MemoryRouter>
    </StrictMode>,
  )

const box = () => screen.getByRole('textbox', { name: 'Your question' }) as HTMLTextAreaElement
const askButton = () => screen.getByRole('button', { name: /^(Ask$|Ask again in|Answering)/ }) as HTMLButtonElement
async function ask(q: string) {
  fireEvent.change(box(), { target: { value: q } })
  await act(async () => void fireEvent.click(askButton()))
}
const turn = (q: string) => screen.getByRole('article', { name: q })
const sourcesOf = (q: string) => within(turn(q)).getByRole('region', { name: /^Sources?\b/ })
const noSources = (q: string) => expect(within(turn(q)).queryByRole('region', { name: /^Sources?\b/ })).toBeNull()
const signalOf = (i = 0) => fetchMock.mock.calls[i][1].signal as AbortSignal

describe('Ask: sending', () => {
  it('has the button off while the box is empty and limits a question to 1,000 characters', () => {
    show()
    expect(askButton().disabled).toBe(true)
    fireEvent.change(box(), { target: { value: '   ' } })
    expect(askButton().disabled).toBe(true)
    expect(box().maxLength).toBe(1000)
  })

  it('sends the question with mode auto and nothing else, then clears the box', async () => {
    respond('oneshot-answered')
    show()
    await ask('  What is the fee?  ')
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/chat\/stream$/)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ query: 'What is the fee?', mode: 'auto', profile_confirmed: false })
    expect(box().value).toBe('')
  })

  it('keeps the keyboard in the box when the pressed button goes off or away', async () => {
    fetchMock.mockImplementationOnce(async () => stream(frame('sources', { chunks: [] })))
    respond('oneshot-answered')
    show()
    fireEvent.change(box(), { target: { value: 'q' } })
    askButton().focus()
    await act(async () => void fireEvent.click(askButton()))
    expect(document.activeElement).toBe(box())
    const again = within(turn('q')).getByRole('button', { name: 'Ask again' })
    again.focus()
    await act(async () => void fireEvent.click(again))
    expect(document.activeElement).toBe(box())
  })

  it('a suggestion sends itself', async () => {
    respond('oneshot-answered')
    show()
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Do I need APS for TUM?' })))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).query).toBe('Do I need APS for TUM?')
    expect(document.activeElement).toBe(box()) // the examples go away
  })
})

describe('Ask: answers', () => {
  it('shows the answer, its numbered sources and the official passages searched', async () => {
    respond('oneshot-answered')
    show()
    await ask('fee?')
    const t = turn('fee?')
    expect(t.textContent).toContain('The semester fee is 85 EUR')
    expect(within(t).getByText('Searched official pages: 2 passages')).toBeTruthy()
    expect(within(t).getByRole('button', { name: 'Source 1: Fees and charges (1)' })).toBeTruthy()
    const link = within(sourcesOf('fee?')).getByRole('link', { name: /Open the official page/ })
    expect(link.getAttribute('href')).toBe('https://www.tum.de/en/fees-1')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(within(sourcesOf('fee?')).getByText('Semester fee')).toBeTruthy()
  })

  it('gives each page its number by the marker of the citation, not by position, and links only allowed hosts', async () => {
    const answer = {
      answered_by: 'oneshot', text: 'A [2]. B [5]. C [9].', refused: false, refusal_reason: null, cached: false, quoted: false, used_pasted_text: false, coverage: null,
      usage: { llm_calls: 1, prompt_tokens: 0, completion_tokens: 0, model: null },
      citations: [
        { marker: 5, chunk_id: 'b', url: 'https://evil.example/x', title: 'Fifth', section_path: '' },
        { marker: 2, chunk_id: 'a', url: 'https://www.tum.de/a', title: 'Second', section_path: '' },
      ],
    }
    fetchMock.mockImplementationOnce(async () => stream(frame('answer', answer)))
    show()
    await ask('q')
    expect(within(turn('q')).getByRole('button', { name: 'Source 1: Second' })).toBeTruthy()
    expect(within(turn('q')).queryByRole('button', { name: /^Source 9/ })).toBeNull()
    expect(turn('q').textContent).toContain('C [\u20609].') // no citation for it: left as text, never pointed elsewhere
    const marker = within(turn('q')).getByRole('button', { name: 'Source 2: Fifth' })
    fireEvent.click(marker)
    expect(marker.getAttribute('aria-pressed')).toBe('true')
    expect(within(sourcesOf('q')).getByText('Fifth').closest('li')!.getAttribute('aria-current')).toBe('true')
    expect(within(sourcesOf('q')).getAllByRole('link')).toHaveLength(1)
  })

  it('keeps the sources beside their own answer, and shows none for a refusal', async () => {
    respond('oneshot-answered', 'oneshot-gate-refusal')
    show()
    await ask('first')
    await ask('second')
    noSources('second')
    expect(within(sourcesOf('first')).getByRole('link', { name: /Open the official page/ })).toBeTruthy()
  })

  it('a refusal is a neutral notice with a way to the check, not an error', async () => {
    respond('oneshot-gate-refusal')
    show()
    await ask('chances?')
    const t = turn('chances?')
    expect(t.textContent).toContain("I don't have enough grounded evidence")
    expect(within(t).queryByRole('alert')).toBeNull()
    expect(within(t).getByRole('link', { name: 'Check my eligibility' }).getAttribute('href')).toBe('/check')
    noSources('chances?')
  })

  it('a coverage pointer shows its links', async () => {
    respond('coverage-pointer')
    show()
    await ask('LMU?')
    const t = turn('LMU?')
    expect(t.textContent).toContain("that university isn't covered here yet")
    expect(within(t).getByRole('link', { name: /^DAAD international programmes database/ }).getAttribute('href')).toMatch(/^https:\/\/www2\.daad\.de\//)
  })

  const answered = (over: object) => {
    const base = JSON.parse(/event: answer\ndata: (.*)/.exec(sse('oneshot-answered'))![1])
    fetchMock.mockImplementationOnce(async () => stream(frame('answer', { ...base, ...over })))
  }

  it('lists a page once with every part used, and also a source the words do not name', async () => {
    const cite = (marker: number, page: string, section_path: string) => ({ marker, chunk_id: `c${marker}`, url: `https://www.tum.de/${page}`, title: page, section_path })
    answered({ text: 'Fee [1][2].', citations: [cite(1, 'fees', 'Winter'), { ...cite(2, 'fees', 'Summer'), title: 'late fees' }, cite(3, 'dates', 'Terms')] })
    show()
    await ask('q')
    const items = within(sourcesOf('q')).getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toHaveLength(2)
    expect(items[0]).toContain('WinterSummer')
    expect(items[0]).toContain('fees; late fees')
    expect(items[1]).toContain('dates')
    expect(within(turn('q')).getAllByRole('button', { name: /^Source / })).toHaveLength(1)
  })

  it('markup in a question, an answer, a title or a section is shown, never run', async () => {
    const evil = '<img src=x onerror=alert(1)>'
    answered({ text: `${evil} [1]`, citations: [{ marker: 1, chunk_id: 'c', url: 'https://www.tum.de/a', title: evil, section_path: `Part ${evil}` }] })
    show()
    await ask(evil)
    expect(document.querySelector('img')).toBeNull()
    expect(turn(evil).textContent!.split(evil)).toHaveLength(5)
  })

  it('types a new answer, with its whole text in the page at once, and never one that was there before', async () => {
    respond('oneshot-answered')
    show()
    await ask('q')
    expect(document.querySelector('.is-typing')!.textContent).toContain('The semester fee is 85 EUR')
    cleanup()
    respond('oneshot-answered')
    show()
    expect(document.querySelector('.is-typing')).toBeNull()
    await ask('new')
    expect(turn('q').querySelector('.is-typing')).toBeNull()
    expect(turn('new').querySelector('.is-typing')).toBeTruthy()
  })

  it('marks a reused answer', async () => {
    respond('oneshot-cached')
    show()
    await ask('q')
    expect(within(turn('q')).getByText(/written earlier for the same question/)).toBeTruthy()
  })

  it('shows the agent steps after an escalation', async () => {
    respond('auto-escalated')
    show()
    await ask('q')
    const t = turn('q')
    expect(within(t).getByText('The first pass could not answer. Looking further.')).toBeTruthy()
    expect(t.textContent).toContain('Searched official pages: 2 passages found.')
    expect(t.textContent).toContain('The semester fee is 85 EUR')
  })

  it('updates the process panel as events arrive and announces them', async () => {
    let feed!: ReturnType<typeof live>
    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => (feed = live(init.signal!)).res)
    show()
    await ask('q')
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Sending your question')
    expect(askButton().getAttribute('aria-disabled')).toBe('true')
    await feed.send(frame('sources', { chunks: [] }))
    expect(status.textContent).toBe('Searched official pages: 0 passages')
    await feed.send(frame('step', { n: 1, tool: 'get_requirements', args: {}, ok: false, summary: 'No such programme.', markers: [], ms: 12 }))
    expect(status.textContent).toBe('Read the programme requirements: No such programme. (failed)')
    expect(turn('q').querySelector('details')!.open).toBe(true)
  })
})

describe('Ask: failures', () => {
  it('an error event shows its message and Ask again sends the same question', async () => {
    respond('error-agent-no-key', 'oneshot-answered')
    show()
    await ask('q')
    expect(within(turn('q')).getByRole('alert').textContent).toContain('the agent needs the language model')
    await act(async () => void fireEvent.click(within(turn('q')).getByRole('button', { name: 'Ask again' })))
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).query).toBe('q')
    expect(screen.getAllByRole('article', { name: 'q' })).toHaveLength(1)
    expect(turn('q').textContent).toContain('The semester fee is 85 EUR')
  })

  it('a stream cut short is an error with a retry, and its steps stay', async () => {
    fetchMock.mockImplementationOnce(async () => stream(frame('sources', { chunks: [] })))
    show()
    await ask('q')
    expect(within(turn('q')).getByRole('alert').textContent).toContain('dropped before the answer finished')
    expect(within(turn('q')).getByText('Searched official pages: 0 passages')).toBeTruthy()
    expect(within(turn('q')).getByRole('button', { name: 'Ask again' })).toBeTruthy()
  })

  it('says when the reply is quoted passages, and not when the model wrote it', async () => {
    respond('oneshot-no-key', 'oneshot-answered')
    show()
    await ask('quoted')
    await ask('written')
    expect(within(turn('quoted')).getByText(/quoted passages, not a written answer/)).toBeTruthy()
    expect(within(turn('written')).queryByText(/quoted passages/)).toBeNull()
  })

  it('a 429 counts down and blocks asking until the wait is over', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(async () => new Response('{"detail":"slow down"}', { status: 429, headers: { 'Retry-After': '3' } }))
    show()
    await ask('q')
    expect(within(turn('q')).getByRole('alert').textContent).toContain('Too many requests')
    expect(askButton().textContent).toBe('Ask again in 3 s')
    fireEvent.change(box(), { target: { value: 'another' } })
    await act(async () => void fireEvent.click(askButton()))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(3100)))
    expect(askButton().textContent).toBe('Ask')
  })

  it('a 429 on an older turn asked again blocks asking too', async () => {
    fetchMock.mockImplementationOnce(async () => stream(frame('sources', { chunks: [] })))
    respond('oneshot-answered')
    fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 429, headers: { 'Retry-After': '30' } }))
    show()
    await ask('first')
    await ask('second')
    await act(async () => void fireEvent.click(within(turn('first')).getByRole('button', { name: 'Ask again' })))
    expect(askButton().textContent).toBe('Ask again in 30 s')
  })

  it('a new conversation does not end the wait', async () => {
    fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 429, headers: { 'Retry-After': '30' } }))
    show()
    await ask('q')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'New conversation' })))
    expect(screen.queryByRole('article')).toBeNull()
    expect(askButton().textContent).toBe('Ask again in 30 s')
  })

  it('gives up on a stream that never finishes', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => live(init.signal!).res)
    show()
    await ask('q')
    await act(async () => void (await vi.advanceTimersByTimeAsync(150_000)))
    expect(signalOf().aborted).toBe(true)
    expect(within(turn('q')).getByRole('alert').textContent).toContain('took too long')
  })
})

describe('Ask: leaving and reloading', () => {
  const hang = () => fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => live(init.signal!).res)

  it('aborts the request when the screen goes away; the turn comes back interrupted', async () => {
    hang()
    const first = show()
    await ask('q')
    await act(async () => first.unmount())
    expect(signalOf().aborted).toBe(true)
    show()
    expect(turn('q').textContent).toContain('This answer was interrupted.')
    expect(within(turn('q')).getByRole('button', { name: 'Ask again' })).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the conversation for the tab: a new mount shows it without asking again', async () => {
    respond('oneshot-answered')
    const first = show()
    await ask('q')
    first.unmount()
    show()
    expect(turn('q').textContent).toContain('The semester fee is 85 EUR')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ignores unreadable stored data', () => {
    sessionStorage.setItem(STORAGE_KEY, '[{"id":1,"query":5}]')
    show()
    expect(screen.queryByRole('article')).toBeNull()
  })

  it('says so when the browser will not keep the conversation', async () => {
    respond('oneshot-answered')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    show()
    await ask('q')
    expect(screen.getByText(/a reload will lose it/)).toBeTruthy()
  })

  it('New conversation aborts what is running and clears everything', async () => {
    hang()
    show()
    await ask('q')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'New conversation' })))
    expect(signalOf().aborted).toBe(true)
    expect(screen.queryByRole('article')).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(askButton().getAttribute('aria-disabled')).toBeNull()
  })
})

// what the Check screen keeps after a check: the details it was for, under one key (check/form.ts RESULT_KEY)
const PROFILE = { schema_version: 'profile-v5', degree_country: 'Atlantis', grade: { obtained: '8.1', best: '10', passing: '5' } }
const seedChecked = (intake = 'winter', year = 2027) =>
  sessionStorage.setItem(RESULT_KEY, JSON.stringify({ key: JSON.stringify({ profile: PROFILE, intake, year, targets: ['tum-m-sc-informatics'] }), response: demo }))
const tick = () => screen.getByRole('checkbox', { name: 'Use the details I checked' }) as HTMLInputElement
const sent = (i = 0) => JSON.parse(fetchMock.mock.calls[i][1].body)

describe('Ask: use the details I checked', () => {
  it('without a check there is nothing to tick and a way to the check', async () => {
    respond('oneshot-answered')
    show()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByRole('link', { name: 'check your profile first' }).getAttribute('href')).toBe('/check')
    await ask('fee?')
    expect(sent()).toEqual({ query: 'fee?', mode: 'auto', profile_confirmed: false })
  })

  it('offers the tick unticked, says what the AI provider gets, and sends no profile until it is ticked', async () => {
    seedChecked()
    respond('oneshot-answered')
    show()
    expect(tick().checked).toBe(false)
    expect(screen.getByText(/does not get the values you entered/)).toBeTruthy()
    expect(screen.getByText(/winter 2027/)).toBeTruthy()
    await ask('fee?')
    expect(sent()).toEqual({ query: 'fee?', mode: 'auto', profile_confirmed: false })
  })

  it('ticked: sends exactly the checked profile, confirmed, with its intake and year', async () => {
    seedChecked('summer', 2028)
    respond('oneshot-no-key')
    show()
    fireEvent.click(tick())
    await ask('fee?')
    expect(sent()).toEqual({ query: 'fee?', mode: 'auto', profile: PROFILE, profile_confirmed: true, intake: 'summer', starting_year: 2028 })
  })

  it('stays ticked between questions and reaches every way of sending: a suggestion, Enter, Ask again', async () => {
    seedChecked()
    respond('oneshot-no-key', 'error-agent-no-key', 'oneshot-no-key')
    show()
    fireEvent.click(tick())
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Do I need APS for TUM?' })))
    expect(tick().checked).toBe(true)
    fireEvent.change(box(), { target: { value: 'one' } })
    await act(async () => void fireEvent.keyDown(box(), { key: 'Enter' }))
    await act(async () => void fireEvent.click(within(turn('one')).getByRole('button', { name: 'Ask again' })))
    for (const i of [0, 1, 2]) expect(sent(i)).toMatchObject({ profile: PROFILE, profile_confirmed: true })
  })

  it('Ask again does not drop the details silently: unticked, it is off and says what to do; it never sends without the tick', async () => {
    seedChecked()
    respond('error-agent-no-key')
    show()
    fireEvent.click(tick())
    await ask('fee?')
    fireEvent.click(tick())
    const again = within(turn('fee?')).getByRole('button', { name: 'Ask again' })
    expect(again.getAttribute('aria-disabled')).toBe('true')
    expect(within(turn('fee?')).getByText(/Tick “Use the details I checked” to ask this again/)).toBeTruthy()
    await act(async () => void fireEvent.click(again))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(tick())
    respond('oneshot-no-key')
    await act(async () => void fireEvent.click(within(turn('fee?')).getByRole('button', { name: 'Ask again' })))
    expect(sent(1)).toMatchObject({ profile: PROFILE, profile_confirmed: true })
  })

  it('a turn asked without details is asked again without them, even if the tick is on now', async () => {
    seedChecked()
    respond('error-agent-no-key', 'oneshot-answered')
    show()
    await ask('fee?')
    fireEvent.click(tick())
    await act(async () => void fireEvent.click(within(turn('fee?')).getByRole('button', { name: 'Ask again' })))
    expect(sent(1)).toEqual({ query: 'fee?', mode: 'auto', profile_confirmed: false })
  })

  it('is unticked after a reload, and when the form was edited (Check dropped its result)', () => {
    seedChecked()
    show()
    fireEvent.click(tick())
    cleanup()
    show()
    expect(tick().checked).toBe(false)
    cleanup()
    sessionStorage.removeItem(RESULT_KEY)
    show()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('ignores a stored result it cannot read', () => {
    const key = (details: object) => JSON.stringify({ ...details, intake: 'winter', year: 2027 })
    const bad = [
      'nope', '{"key":"x"}',
      JSON.stringify({ key: key({ profile: PROFILE }), response: 0 }), // never a real check response
      JSON.stringify({ key: key({ profile: PROFILE }), response: { results: 'nope' } }),
      JSON.stringify({ key: key({ profile: 5 }), response: demo }),
      JSON.stringify({ key: key({ profile: { x: 1 } }), response: demo }), // not a profile
      JSON.stringify({ key: JSON.stringify({ profile: PROFILE, intake: 'autumn', year: 2027 }), response: demo }),
    ]
    for (const entry of bad) {
      sessionStorage.setItem(RESULT_KEY, entry)
      show()
      expect(screen.queryByRole('checkbox')).toBeNull()
      cleanup()
    }
  })

  it('never writes the profile into the conversation kept for the tab, only that details were used', async () => {
    seedChecked()
    respond('oneshot-no-key')
    show()
    fireEvent.click(tick())
    await ask('fee?')
    const kept = sessionStorage.getItem(STORAGE_KEY) ?? ''
    expect(kept).not.toContain('Atlantis')
    expect(JSON.parse(kept)[0].used).toBe('profile')
  })

  it('says the details were not used when no model answered', async () => {
    seedChecked()
    respond('oneshot-no-key')
    show()
    fireEvent.click(tick())
    await ask('fee?')
    expect(within(turn('fee?')).getByText('Your details were not used: only a written answer can use them, and none is available right now.')).toBeTruthy()
  })

  it('does not say that when the agent answered', async () => {
    seedChecked()
    respond('agent-answered')
    show()
    fireEvent.click(tick())
    await ask('fee?')
    expect(within(turn('fee?')).queryByText(/were not used/)).toBeNull()
  })

  it('New conversation unticks it', async () => {
    seedChecked()
    respond('oneshot-no-key')
    show()
    fireEvent.click(tick())
    await ask('fee?')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'New conversation' })))
    expect(tick().checked).toBe(false)
  })
})

const PAGE = 'Tuition is 0 EUR. Secret-marker-4711.'
const openPaste = () => fireEvent.click(screen.getByRole('button', { name: 'Add the text of a page' }))
const pasteBox = () => screen.getByRole('textbox', { name: 'Pasted page' }) as HTMLTextAreaElement
const paste = (text: string) => (openPaste(), fireEvent.change(pasteBox(), { target: { value: text } }))

describe('Ask: paste a page', () => {
  it('opens a box that says it may be sent and is not stored, limited to 8,000 characters', () => {
    show()
    expect(screen.queryByRole('textbox', { name: 'Pasted page' })).toBeNull()
    openPaste()
    expect(pasteBox().maxLength).toBe(8000)
    expect(screen.getByText('May be sent to an AI provider. Not stored.')).toBeTruthy()
  })

  it('sends the page with the question, trimmed, and nothing else new', async () => {
    respond('oneshot-pasted')
    show()
    paste(`  ${PAGE}\n`)
    await ask('fee?')
    expect(sent()).toEqual({ query: 'fee?', mode: 'auto', profile_confirmed: false, user_source: PAGE })
  })

  it('a blank paste is not sent', async () => {
    respond('oneshot-answered')
    show()
    paste('  \n ')
    await ask('fee?')
    expect(sent()).toEqual({ query: 'fee?', mode: 'auto', profile_confirmed: false })
  })

  it('stays in the box for the next question until it is removed', async () => {
    respond('oneshot-pasted', 'oneshot-pasted', 'oneshot-answered')
    show()
    paste(PAGE)
    await ask('one')
    await ask('two')
    expect(pasteBox().value).toBe(PAGE)
    expect(sent(1).user_source).toBe(PAGE)
    fireEvent.click(screen.getByRole('button', { name: 'Remove the pasted page' }))
    expect(screen.queryByRole('textbox', { name: 'Pasted page' })).toBeNull()
    await ask('three')
    expect(sent(2)).toEqual({ query: 'three', mode: 'auto', profile_confirmed: false })
  })

  it('never goes with the details: one turns the other off', async () => {
    seedChecked()
    respond('oneshot-pasted', 'oneshot-no-key')
    show()
    fireEvent.click(tick())
    openPaste()
    expect(tick().checked).toBe(false)
    fireEvent.change(pasteBox(), { target: { value: PAGE } })
    await ask('a')
    expect(sent()).not.toHaveProperty('profile')
    fireEvent.click(tick())
    expect(screen.queryByRole('textbox', { name: 'Pasted page' })).toBeNull()
    await ask('b')
    expect(sent(1)).not.toHaveProperty('user_source')
    expect(sent(1)).toMatchObject({ profile_confirmed: true })
  })

  it('is never written to the tab storage, and the turn keeps only that a page was used', async () => {
    respond('oneshot-pasted')
    show()
    paste(PAGE)
    await ask('fee?')
    const everything = JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage })
    expect(everything).not.toContain('Secret-marker-4711')
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]')[0].used).toBe('page')
  })

  it('heads an answer that used it as unverified, and its source has no link', async () => {
    respond('oneshot-pasted')
    show()
    paste(PAGE)
    await ask('fee?')
    const t = turn('fee?')
    expect(within(t).getByText('Not verified: this answer uses text you pasted')).toBeTruthy()
    expect(within(sourcesOf('fee?')).getByText('Pasted by you (user-provided, not verified)')).toBeTruthy()
    expect(within(sourcesOf('fee?')).queryByRole('link')).toBeNull()
  })

  it('an answer that did not use it has no such heading', async () => {
    respond('oneshot-answered')
    show()
    await ask('fee?')
    expect(screen.queryByText(/Not verified/)).toBeNull()
  })

  it('Ask again sends the page only while it is in the box: after a reload it is off until the page is pasted again', async () => {
    respond('error-agent-no-key', 'oneshot-pasted')
    show()
    paste(PAGE)
    await ask('fee?')
    cleanup()
    show()
    const again = within(turn('fee?')).getByRole('button', { name: 'Ask again' })
    expect(again.getAttribute('aria-disabled')).toBe('true')
    expect(within(turn('fee?')).getByText('Paste the page again to ask this again.')).toBeTruthy()
    await act(async () => void fireEvent.click(again))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    paste(PAGE)
    await act(async () => void fireEvent.click(within(turn('fee?')).getByRole('button', { name: 'Ask again' })))
    expect(sent(1).user_source).toBe(PAGE)
  })

  it('New conversation removes the page', async () => {
    respond('oneshot-pasted')
    show()
    paste(PAGE)
    await ask('fee?')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'New conversation' })))
    expect(screen.queryByRole('textbox', { name: 'Pasted page' })).toBeNull()
  })
})

const withId = (name: string, id = 'req_1') => fetchMock.mockImplementationOnce(async () => new Response(sse(name), { headers: { 'content-type': 'text/event-stream', 'x-request-id': id } }))
const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }))
const reportButton = (q: string) => within(turn(q)).getByRole('button', { name: 'Report a problem' })
const noteBox = () => screen.getByRole('textbox', { name: /What is wrong/ }) as HTMLTextAreaElement
const consent = () => screen.getByRole('checkbox', { name: /may be stored/ }) as HTMLInputElement
const sendNote = () => screen.getByRole('button', { name: 'Send note' }) as HTMLButtonElement
const write = (text: string) => fireEvent.change(noteBox(), { target: { value: text } })

describe('Ask: report a problem', () => {
  it('is offered on an answer that has a request id, and kept with the turn', async () => {
    withId('oneshot-answered', 'req_77')
    show()
    await ask('fee?')
    expect(reportButton('fee?')).toBeTruthy()
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]')[0].requestId).toBe('req_77')
  })

  it('is not offered without an id (an older stored turn) or on an error', async () => {
    respond('oneshot-answered', 'error-agent-no-key')
    show()
    await ask('fee?')
    await ask('again?')
    expect(screen.queryByRole('button', { name: 'Report a problem' })).toBeNull()
  })

  it('needs a note and the tick before it can be sent, and the Privacy link opens in a new tab', async () => {
    withId('oneshot-answered')
    show()
    await ask('fee?')
    fireEvent.click(reportButton('fee?'))
    expect(sendNote().disabled).toBe(true)
    expect(noteBox().maxLength).toBe(500)
    write('  ')
    fireEvent.click(consent())
    expect(sendNote().disabled).toBe(true)
    write('The fee is 90')
    expect(sendNote().disabled).toBe(false)
    fireEvent.click(consent())
    expect(sendNote().disabled).toBe(true)
    const link = within(turn('fee?')).getByRole('link', { name: 'Privacy' })
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it('sends exactly the id, the note and the consent, then says how long it is kept and the reference', async () => {
    withId('oneshot-answered', 'req_9')
    reply(201, { stored: true, kept_days: 90 })
    show()
    await ask('fee?')
    fireEvent.click(reportButton('fee?'))
    write('The fee is 90')
    fireEvent.click(consent())
    await act(async () => void fireEvent.click(sendNote()))
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/\/feedback$/)
    expect(sent(1)).toEqual({ request_id: 'req_9', note: 'The fee is 90', consent: true })
    expect(within(turn('fee?')).getByText('Saved for 90 days. Reference: req_9')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: /What is wrong/ })).toBeNull()
  })

  it('sends nothing without the tick, even if the form is submitted by the keyboard', async () => {
    withId('oneshot-answered')
    show()
    await ask('fee?')
    fireEvent.click(reportButton('fee?'))
    write('The fee is 90')
    await act(async () => void fireEvent.submit(noteBox().closest('form')!))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('a full box says so without a countdown, and the note stays', async () => {
    withId('oneshot-answered')
    reply(429, { detail: 'full' }, { 'Retry-After': '86400' })
    show()
    await ask('fee?')
    fireEvent.click(reportButton('fee?'))
    write('The fee is 90')
    fireEvent.click(consent())
    await act(async () => void fireEvent.click(sendNote()))
    expect(within(turn('fee?')).getByRole('alert').textContent).toBe('The limit for notes is reached. Try again later.')
    expect(noteBox().value).toBe('The fee is 90')
  })

  it('an unavailable store or a lost connection says the note was not saved, keeps it, and can be sent again', async () => {
    withId('oneshot-answered')
    reply(503, { detail: 'x' })
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('offline')
    })
    reply(201, { stored: true, kept_days: 90 })
    show()
    await ask('fee?')
    fireEvent.click(reportButton('fee?'))
    write('The fee is 90')
    fireEvent.click(consent())
    for (const _ of [1, 2]) {
      await act(async () => void fireEvent.click(sendNote()))
      expect(within(turn('fee?')).getByRole('alert').textContent).toBe('Your note was not saved.')
      expect(noteBox().value).toBe('The fee is 90')
    }
    await act(async () => void fireEvent.click(sendNote()))
    expect(within(turn('fee?')).getByText(/Saved for 90 days/)).toBeTruthy()
  })

  it('the note is never written to the tab storage', async () => {
    withId('oneshot-answered')
    show()
    await ask('fee?')
    fireEvent.click(reportButton('fee?'))
    write('Secret-note-5150')
    expect(JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage })).not.toContain('Secret-note-5150')
  })
})

describe('Ask: focus, announcements and an edited page', () => {
  it('moves focus into the paste box on open and back to the question box on remove', () => {
    show()
    openPaste()
    expect(document.activeElement).toBe(pasteBox())
    fireEvent.click(screen.getByRole('button', { name: 'Remove the pasted page' }))
    expect(document.activeElement).toBe(box())
  })

  it('says aloud what one extra took away from the other', () => {
    seedChecked()
    show()
    fireEvent.click(tick())
    openPaste()
    expect(screen.getByRole('status').textContent).toBe('Your details are no longer used with your question.')
    fireEvent.change(pasteBox(), { target: { value: PAGE } })
    fireEvent.click(tick())
    expect(screen.getByRole('status').textContent).toBe('The pasted page was removed.')
  })

  it('Ask again will not answer a different page than the one the question was asked with', async () => {
    respond('error-agent-no-key', 'oneshot-pasted')
    show()
    paste(PAGE)
    await ask('fee?')
    fireEvent.change(pasteBox(), { target: { value: 'Another page entirely.' } })
    const again = within(turn('fee?')).getByRole('button', { name: 'Ask again' })
    expect(again.getAttribute('aria-disabled')).toBe('true')
    expect(within(turn('fee?')).getByText(/pasted page changed/)).toBeTruthy()
    await act(async () => void fireEvent.click(again))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.change(pasteBox(), { target: { value: PAGE } })
    await act(async () => void fireEvent.click(within(turn('fee?')).getByRole('button', { name: 'Ask again' })))
    expect(sent(1).user_source).toBe(PAGE)
  })

  it('the note form takes focus on open, gives it back on cancel, and the saved line takes it after sending', async () => {
    withId('oneshot-answered', 'req_f')
    reply(201, { stored: true, kept_days: 90 })
    show()
    await ask('fee?')
    fireEvent.click(reportButton('fee?'))
    expect(document.activeElement).toBe(noteBox())
    fireEvent.click(within(turn('fee?')).getByRole('button', { name: 'Cancel' }))
    expect(document.activeElement).toBe(reportButton('fee?'))
    fireEvent.click(reportButton('fee?'))
    write('The fee is 90')
    fireEvent.click(consent())
    await act(async () => void fireEvent.click(sendNote()))
    expect(document.activeElement).toBe(within(turn('fee?')).getByText('Saved for 90 days. Reference: req_f'))
  })
})

describe('a question typed on Home', () => {
  it('waits in the box, focused and not sent, and is there only once', async () => {
    carried.question = 'Do I need APS?'
    show()
    await act(async () => {})
    expect(box().value).toBe('Do I need APS?')
    expect(document.activeElement).toBe(box())
    expect(fetchMock).not.toHaveBeenCalled()
    cleanup()
    show()
    expect(box().value).toBe('')
  })
})
