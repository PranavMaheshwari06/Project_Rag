// The Ask screen on the transcripts the real /chat/stream route wrote (frontend/fixtures/chat).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Ask from './Ask'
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
  vi.stubGlobal('fetch', fetchMock)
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
const sourcesPanel = () => screen.getByRole('complementary', { name: 'Sources' })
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
    expect(within(t).getByRole('button', { name: 'Show source 1: Fees and charges (1)' })).toBeTruthy()
    const link = within(sourcesPanel()).getByRole('link', { name: /Open the official page/ })
    expect(link.getAttribute('href')).toBe('https://www.tum.de/en/fees-1')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(within(sourcesPanel()).getByText('Semester fee')).toBeTruthy()
  })

  it('matches a number to its citation by marker, not by position, and links only allowed hosts', async () => {
    const answer = {
      answered_by: 'oneshot', text: 'A [2]. B [5]. C [9].', refused: false, refusal_reason: null, cached: false, used_pasted_text: false, coverage: null,
      usage: { llm_calls: 1, prompt_tokens: 0, completion_tokens: 0, model: null },
      citations: [
        { marker: 5, chunk_id: 'b', url: 'https://evil.example/x', title: 'Fifth', section_path: '' },
        { marker: 2, chunk_id: 'a', url: 'https://www.tum.de/a', title: 'Second', section_path: '' },
      ],
    }
    fetchMock.mockImplementationOnce(async () => stream(frame('answer', answer)))
    show()
    await ask('q')
    expect(within(turn('q')).getByRole('button', { name: 'Show source 2: Second' })).toBeTruthy()
    expect(within(turn('q')).queryByRole('button', { name: /Show source 9/ })).toBeNull()
    expect(turn('q').textContent).toContain('C [9].') // no citation for it: left as text, never pointed elsewhere
    const marker = within(turn('q')).getByRole('button', { name: 'Show source 5: Fifth' })
    fireEvent.click(marker)
    expect(marker.getAttribute('aria-pressed')).toBe('true')
    expect(within(sourcesPanel()).getByText('Fifth').closest('li')!.getAttribute('aria-current')).toBe('true')
    expect(within(sourcesPanel()).getAllByRole('link')).toHaveLength(1)
  })

  it('shows the sources of the answer whose number was picked', async () => {
    respond('oneshot-answered', 'oneshot-gate-refusal')
    show()
    await ask('first')
    await ask('second')
    expect(within(sourcesPanel()).getByText('No sources for this reply.')).toBeTruthy()
    fireEvent.click(within(turn('first')).getByRole('button', { name: /Show source 1/ }))
    expect(within(sourcesPanel()).getByRole('link', { name: /Open the official page/ })).toBeTruthy()
  })

  it('a refusal is a neutral notice with a way to the check, not an error', async () => {
    respond('oneshot-gate-refusal')
    show()
    await ask('chances?')
    const t = turn('chances?')
    expect(t.textContent).toContain("I don't have enough grounded evidence")
    expect(within(t).queryByRole('alert')).toBeNull()
    expect(within(t).getByRole('link', { name: 'Check my eligibility' }).getAttribute('href')).toBe('/check')
    expect(within(sourcesPanel()).getByText('No sources for this reply.')).toBeTruthy()
  })

  it('a coverage pointer shows its links', async () => {
    respond('coverage-pointer')
    show()
    await ask('LMU?')
    const t = turn('LMU?')
    expect(t.textContent).toContain("that university isn't covered here yet")
    expect(within(t).getByRole('link', { name: 'DAAD international programmes database' }).getAttribute('href')).toMatch(/^https:\/\/www2\.daad\.de\//)
  })

  it('marks a reused answer', async () => {
    respond('oneshot-cached')
    show()
    await ask('q')
    expect(within(turn('q')).getByText('Reused answer')).toBeTruthy()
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
