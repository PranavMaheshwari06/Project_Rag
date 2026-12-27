// The Ask screen (canvas board "Ask"): one question at a time to /chat/stream in `auto` mode, a process panel fed by
// the stream's events, the answer with numbered sources, and the conversation kept for the tab (D2 journey 2).
// The checked details, a pasted page and feedback are F9; saving an answer is F11.
import { useEffect, useRef, useState } from 'react'
import { ApiError, chatStream } from '../api/client'
import type { components } from '../api/schema'
import { loadChecked } from '../check/form'
import { safeLink } from '../api/links'
import { useCountdown } from '../api/useCountdown'
import { Button, Card, Eyebrow, Pill } from '../ui/primitives'
import Extras from './Extras'
import { carried, MAX_QUERY } from './draft'
import Feedback from './Feedback'
import Quota from './Quota'
import { apply, loadTurns, newTurn, progress, saveTurns, type Turn, type Used } from './turns'
import './ask.css'

// the server starts no model call after 120 s; past this the connection is dead, not slow
const ANSWER_LIMIT_MS = 150_000
const SUGGESTIONS = ['Do I need APS for TUM?', 'How much money goes in the blocked account?', 'How does TUM choose applicants for Informatics?']

type Picked = { turn: number; marker?: number }
type ChatRequest = components['schemas']['ChatRequest']
type Citation = NonNullable<Turn['answer']>['citations'][number]

export default function Ask() {
  const [turns, setTurns] = useState(loadTurns)
  const [stored, setStored] = useState(true)
  useEffect(() => setStored(saveTurns(turns)), [turns])
  const [draft, setDraft] = useState(carried.question)
  // the details of the last check, read once: Check drops them on any edit, and it is another screen. The tick is
  // in memory only (D2): a reload, leaving the screen or a new conversation starts it off
  const [checked] = useState(loadChecked)
  const [useDetails, setUseDetails] = useState(false)
  // a page the student pasted: in memory only, kept until removed; null while the box is closed
  const [page, setPage] = useState<string | null>(null)
  const pasted = page?.trim() || undefined
  // the page each turn was asked with, in memory only, so "Ask again" never answers a different page
  const sentPage = useRef(new Map<number, string>())
  const [running, setRunning] = useState<number | null>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [announce, setAnnounce] = useState('')
  // what is on screen at load is not animated in
  const [acted, setActed] = useState(false)
  const inflight = useRef<AbortController | null>(null)
  // the latest wait still running, whichever turn was refused (an older one can be asked again)
  const retryAt = Math.max(0, ...turns.map((t) => t.error?.retryAt ?? 0)) || undefined
  const wait = useCountdown(retryAt)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    document.title = 'Ask · MastersGapDE'
    if (!carried.question) return
    carried.question = ''
    // a question brought from Home: one Enter sends it. After the page change has moved focus to the content
    queueMicrotask(() => {
      input.current?.focus()
      input.current?.setSelectionRange(MAX_QUERY, MAX_QUERY) // go on typing at the end
    })
  }, [])
  // leaving the screen cancels the request; a model call already running finishes, no new one starts
  useEffect(() => () => inflight.current?.abort(), [])

  const busy = running !== null
  const blocked = busy || wait > 0

  /** The one place a request body is made. Details go only with `used: 'profile'`, which needs the tick's checked
   * details, a page only with the pasted text; null when what the turn used is no longer there, so nothing is sent in
   * its place. The two never go together (the server refuses it). */
  function bodyFor(query: string, used?: Used): ChatRequest | null {
    if (used === 'profile') {
      return checked ? { query, mode: 'auto', profile: checked.profile, profile_confirmed: true, intake: checked.intake, starting_year: checked.year } : null
    }
    if (used === 'page') return pasted ? { query, mode: 'auto', profile_confirmed: false, user_source: pasted } : null
    return { query, mode: 'auto', profile_confirmed: false }
  }
  /** Why a turn cannot be asked again as it was, if it cannot. */
  const missing = ({ id, used }: Turn) =>
    used === 'profile' && !(useDetails && checked) ? 'Tick “Use the details I checked” to ask this again with your details.' :
    used === 'page' && !pasted ? 'Paste the page again to ask this again.' :
    // the page this turn was asked with, while this screen still knows it (after a reload it does not, and any paste serves)
    used === 'page' && sentPage.current.has(id) && sentPage.current.get(id) !== pasted ? 'The pasted page changed. Put the original page back to ask this again.' :
    undefined

  async function send(query: string, id: number, used?: Used) {
    const body = bodyFor(query, used)
    if (!body) return
    if (body.user_source) sentPage.current.set(id, body.user_source)
    const ctl = new AbortController()
    inflight.current = ctl
    let tooLong = false
    const limit = setTimeout(() => ((tooLong = true), ctl.abort()), ANSWER_LIMIT_MS)
    let turn = newTurn(id, query, used)
    const put = () => setTurns((all) => (all.some((t) => t.id === id) ? all.map((t) => (t.id === id ? turn : t)) : [...all, turn]))
    put()
    setActed(true)
    setRunning(id)
    setPicked({ turn: id })
    setAnnounce('Sending your question')
    try {
      for await (const event of chatStream(body, {
        signal: ctl.signal,
        // only an id the notes route would accept: otherwise there is no note to offer
        onRequestId: (requestId) => /^[A-Za-z0-9_-]{1,64}$/.test(requestId) && (turn = { ...turn, requestId }),
      })) {
        if (inflight.current !== ctl) return
        turn = apply(turn, event)
        put()
        setAnnounce(
          turn.answer ? (turn.answer.refused ? turn.answer.text : 'Answer ready')
          : turn.error ? '' // the alert says it
          : line(progress(turn).slice(-1)[0]),
        )
      }
    } catch (e) {
      // replaced, cleared or left: the turn stays without an answer, which reads as interrupted
      if (inflight.current !== ctl || (ctl.signal.aborted && !tooLong)) return
      const error = e instanceof ApiError ? e : new ApiError('bad_response', 'The server sent an answer this page cannot read.')
      turn = { ...turn, error: { message: tooLong ? 'The server took too long to answer.' : error.message, retryAt: error.retryAt } }
      put()
      setAnnounce('')
    } finally {
      clearTimeout(limit)
      if (inflight.current === ctl) {
        inflight.current = null
        setRunning(null)
      }
    }
  }

  function submit(text: string) {
    const query = text.trim()
    if (!query || blocked) return // aria-disabled keeps focus on the button, so the click still arrives
    setDraft('')
    void send(query, (turns[turns.length - 1]?.id ?? 0) + 1, useDetails && checked ? 'profile' : pasted ? 'page' : undefined)
  }

  function reset() {
    inflight.current?.abort()
    inflight.current = null
    setRunning(null)
    setTurns([])
    setUseDetails(false)
    setPage(null)
    sentPage.current.clear()
    setPicked(null)
    setAnnounce('')
    input.current?.focus()
  }

  const shownId = picked?.turn ?? turns[turns.length - 1]?.id
  const shown = turns.find((t) => t.id === shownId)
  const sources = shown?.answer && !shown.answer.refused ? shown.answer.citations : []

  return (
    <div className="ask">
      <div className="ask-head">
        <div className="ask-intro">
          <Eyebrow>Ask with sources</Eyebrow>
          <h1 id="screen-title" className="serif ask-title">
            Ask about applying.
          </h1>
          <p>
            Answers come from official university and German government pages, with numbered sources. If the pages don’t
            say, it tells you so. Each question is answered on its own.
          </p>
        </div>
        {turns.length > 0 && (
          <Button variant="ghost" small onClick={reset}>
            New conversation
          </Button>
        )}
      </div>

      <div className="ask-cols">
        <div className="ask-main">
          {turns.map((t) => (
            <Exchange key={t.id} turn={t} running={running === t.id} animate={acted} picked={picked?.turn === t.id ? picked.marker : undefined}
              blocked={blocked} needs={missing(t)}
              onPick={(marker) => setPicked({ turn: t.id, marker })}
              onAgain={() => {
                if (blocked || missing(t)) return
                input.current?.focus() // the pressed button goes away
                void send(t.query, t.id, t.used)
              }} />
          ))}

          <Card as="section" aria-label="Your next question" className="ask-composer">
            <form className="ask-form" onSubmit={(e) => {
              e.preventDefault()
              submit(draft)
              input.current?.focus() // the cleared box turns the button off, which would drop the keyboard
            }}>
              <label htmlFor="ask-q">Your question</label>
              <textarea id="ask-q" ref={input} className="input" rows={2} maxLength={MAX_QUERY} value={draft}
                aria-describedby="ask-note ask-quota" placeholder="For example: Do I need APS for TUM?"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
                  e.preventDefault()
                  submit(draft)
                }} />
              <Extras checked={checked} useDetails={useDetails} page={page}
                onDetails={(on) => {
                  setUseDetails(on)
                  if (on && page !== null) (setPage(null), setAnnounce('The pasted page was removed.'))
                }}
                onPage={(text) => {
                  setPage(text)
                  if (text === null) input.current?.focus() // the pressed button goes away
                  else if (useDetails) (setUseDetails(false), setAnnounce('Your details are no longer used with your question.'))
                }} />
              <div className="ask-send">
                <span id="ask-note" className="ask-note">
                  Your question may be sent to an AI provider. Leave out names and ID numbers.
                </span>
                <Button type="submit" disabled={!draft.trim()} aria-disabled={blocked || undefined}>
                  {wait > 0 ? `Ask again in ${wait} s` : busy ? 'Answering…' : 'Ask'}
                </Button>
              </div>
              <Quota busy={busy} />
            </form>
            <div className="ask-suggestions">
              {SUGGESTIONS.map((q) => (
                <Button key={q} variant="ghost" small aria-disabled={blocked || undefined} onClick={() => submit(q)}>
                  {q}
                </Button>
              ))}
            </div>
          </Card>
          {!stored && <p className="ask-note">This browser does not let the page keep the conversation, so a reload will lose it.</p>}
        </div>

        <aside aria-label="Sources" className="ask-sources">
          <h2 className="serif">Sources</h2>
          {sources.length ? (
            <ol>
              {sources.map((c) => (
                <Source key={`${shownId}-${c.marker}`} citation={c} current={picked?.turn === shownId && picked?.marker === c.marker} />
              ))}
            </ol>
          ) : (
            <p className="ask-note">{!shown ? 'Sources appear here with each answer.' : running === shown.id ? 'Waiting for the answer…' : 'No sources for this reply.'}</p>
          )}
        </aside>
      </div>
      {/* one region that is always there, so each new line is announced */}
      <p role="status" className="sr-only">
        {announce}
      </p>
    </div>
  )
}

const line = (s: { text: string; failed?: boolean }) => `${s.text}${s.failed ? ' (failed)' : ''}`

type ExchangeProps = {
  turn: Turn
  running: boolean
  animate: boolean
  picked?: number
  blocked: boolean
  /** why "Ask again" is off, if it is */
  needs?: string
  onPick: (marker: number) => void
  onAgain: () => void
}

function Exchange({ turn, running, animate, picked, blocked, needs, onPick, onAgain }: ExchangeProps) {
  const { answer, error } = turn
  const steps = progress(turn)
  const motion = (cls: string) => (animate ? ` ${cls}` : '')
  const interrupted = !running && !answer && !error
  const again = (
    <>
      <Button variant="ghost" small aria-disabled={blocked || !!needs || undefined} onClick={onAgain}>
        Ask again
      </Button>
      {needs && <span className="ask-note">{needs}</span>}
    </>
  )
  return (
    <article aria-labelledby={`ask-q-${turn.id}`} className="ask-turn">
      <h2 id={`ask-q-${turn.id}`} className={`ask-question${motion('m-rise')}`}>
        {turn.query}
      </h2>

      {(running || steps.length > 0) && (
        // open while it runs, closed when done; the reader can open it again
        <details className="ask-process" open={running || !answer}>
          <summary>
            How this was answered
            {answer && ` · ${answer.usage.llm_calls} model ${answer.usage.llm_calls === 1 ? 'call' : 'calls'}`}
          </summary>
          <ul>
            {steps.map((s, i) => (
              <li key={i} className={`${s.failed ? 'is-failed' : 'is-done'}${motion('m-slide')}`}>
                <span aria-hidden="true">{s.failed ? '×' : '✓'}</span>
                <span>{line(s)}</span>
                {s.ms !== undefined && <span className="mono ask-ms">{Math.round(s.ms)} ms</span>}
              </li>
            ))}
            {running && (
              <li>
                <span aria-hidden="true" className="ask-spin m-spin" />
                <span>{steps.length ? 'Working…' : 'Sending your question…'}</span>
              </li>
            )}
          </ul>
          {turn.chunks && turn.chunks.length > 0 && (
            <details className="ask-passages">
              <summary>Show the passages searched</summary>
              <ul>
                {turn.chunks.map((c) => (
                  <li key={c.chunk_id}>
                    {c.title}
                    {c.section_path && ` · ${c.section_path}`}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </details>
      )}

      {answer && (
        <Card className={`ask-answer${answer.refused ? ' is-refusal' : ''}${answer.used_pasted_text ? ' is-unverified' : ''}${motion('m-rise')}`}>
          {answer.used_pasted_text && (
            <strong className="ask-unverified">
              <span aria-hidden="true">!</span> UNVERIFIED: uses text you pasted
            </strong>
          )}
          {answer.cached && <Pill>Reused answer</Pill>}
          <p className="ask-text">
            {answer.refused ? (answer.coverage?.message ?? answer.text) : <Cited text={answer.text} citations={answer.citations} picked={picked} onPick={onPick} />}
          </p>
          {answer.coverage && answer.coverage.links.length > 0 && (
            <ul className="ask-links">
              {answer.coverage.links.map((l) => (
                <li key={l.url}>
                  <External url={l.url}>{l.title}</External>
                </li>
              ))}
            </ul>
          )}
          <div className="ask-foot">
            <span className="ask-note">
              {answer.refused ? 'No answer given: it does not guess.' : `${answer.quoted ? 'These are quoted passages, not a written answer. ' : ''}Check the official page before you rely on it.`}
            </span>
            {/* with a model and details the agent answers; a one-shot reply cannot see them */}
            {turn.used === 'profile' && answer.answered_by === 'oneshot' && (
              <span className="ask-note">Your details were not used: only a written answer can use them, and none is available right now.</span>
            )}
            {answer.refused && (
              <Button to="/check" small>
                Check my eligibility
              </Button>
            )}
          </div>
          {turn.requestId && <Feedback key={turn.requestId} requestId={turn.requestId} />}
        </Card>
      )}

      {error && (
        <div className="ask-failed">
          <p role="alert">{error.message}</p>
          {again}
        </div>
      )}
      {interrupted && (
        <div className="ask-failed">
          <p>This answer was interrupted.</p>
          {again}
        </div>
      )}
    </article>
  )
}

type CitedProps = { text: string; citations: Citation[]; picked?: number; onPick: (marker: number) => void }

/** The answer as plain text, each [n] with a citation of that marker turned into a button. */
function Cited({ text, citations, picked, onPick }: CitedProps) {
  // split on a capture group: odd parts are the numbers
  return text.split(/\[(\d+)\]/).map((part, i) => {
    if (i % 2 === 0) return part
    const citation = citations.find((c) => c.marker === Number(part))
    if (!citation) return `[${part}]`
    return (
      <button key={i} type="button" className="mono ask-marker" aria-pressed={picked === citation.marker}
        aria-label={`Show source ${citation.marker}: ${citation.title}`} onClick={() => onPick(citation.marker)}>
        {citation.marker}
      </button>
    )
  })
}

function Source({ citation, current }: { citation: Citation; current: boolean }) {
  const item = useRef<HTMLLIElement>(null)
  // on a phone the list is below the answer: bring the picked source into view ('nearest' does not move it otherwise)
  useEffect(() => {
    if (current) item.current?.scrollIntoView?.({ block: 'nearest' })
  }, [current])
  return (
    <li ref={item} aria-current={current || undefined} className="card ask-source">
      <div className="ask-source-head">
        <span className="mono ask-badge">{citation.marker}</span>
        <strong>{citation.title}</strong>
      </div>
      {citation.section_path && <span className="ask-note">{citation.section_path}</span>}
      <External url={citation.url}>Open the official page ↗</External>
    </li>
  )
}

/** A link only to an allowed host; anything else (a pasted source has no URL) shows no link. */
function External({ url, children }: { url: string; children: string }) {
  const safe = safeLink(url)
  if (!safe) return null
  return (
    <a className="ask-link" href={safe.href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}
