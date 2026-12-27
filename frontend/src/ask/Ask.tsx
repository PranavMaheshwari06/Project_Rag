// The Ask screen: one question at a time to /chat/stream in `auto` mode, the steps while it works, then the answer with
// its own sources beside it, and the conversation kept for the tab (D2 journey 2).
import { useEffect, useRef, useState } from 'react'
import { ApiError, chatStream } from '../api/client'
import type { components } from '../api/schema'
import { loadChecked } from '../check/form'
import { safeLink } from '../api/links'
import { useCountdown } from '../api/useCountdown'
import { CHAT } from '../content/home'
import { useReducedMotion } from '../design/motion'
import { Icon } from '../ui/icons'
import { OutLink } from '../ui/parts'
import { Button } from '../ui/primitives'
import { AnswerText, byPage } from '../ui/Reply'
import Extras from './Extras'
import { carried, MAX_QUERY } from './draft'
import Feedback from './Feedback'
import Quota from './Quota'
import { apply, loadTurns, newTurn, progress, saveTurns, type Turn, type Used } from './turns'
import './ask.css'

// the server starts no model call after 120 s; past this the connection is dead, not slow
const ANSWER_LIMIT_MS = 150_000
const SUGGESTIONS = ['Do I need APS for TUM?', 'How much money goes in the blocked account?', 'How does TUM choose applicants for Informatics?']

type ChatRequest = components['schemas']['ChatRequest']
type Answer = NonNullable<Turn['answer']>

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
  const [announce, setAnnounce] = useState('')
  // the turns asked on this visit: what is on screen at load does not type itself again
  const fresh = useRef(new Set<number>())
  const still = useReducedMotion()
  const inflight = useRef<AbortController | null>(null)
  // the latest wait still running, whichever turn was refused (an older one can be asked again)
  const [held, setHeld] = useState(0) // a wait outlives the conversation it came from
  const retryAt = Math.max(held, ...turns.map((t) => t.error?.retryAt ?? 0)) || undefined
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

  // the question goes to the top, so its answer is read from the start
  useEffect(() => {
    if (running !== null) document.getElementById(`ask-turn-${running}`)?.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' })
  }, [running, still])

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
    fresh.current.add(id)
    setRunning(id)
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
    setHeld(retryAt ?? 0)
    setTurns([])
    setUseDetails(false)
    setPage(null)
    sentPage.current.clear()
    setAnnounce('')
    input.current?.focus()
  }

  return (
    <div className="ask">
      <div className="screen-head">
        <h1 id="screen-title">Ask a question</h1>
        <p>
          Answers come from official university and government pages and show their source. If the pages do not say it, you
          are told so.
        </p>
      </div>

      {turns.length > 0 && (
        <div className="ask-turns">
          {turns.map((t) => (
            <Exchange key={t.id} turn={t} running={running === t.id} typing={fresh.current.has(t.id)} blocked={blocked} needs={missing(t)}
              onAgain={() => {
                if (blocked || missing(t)) return
                input.current?.focus() // the pressed button goes away
                void send(t.query, t.id, t.used)
              }} />
          ))}
        </div>
      )}

      <section aria-label="Your next question" className="ask-next">
        <form className="card ask-form" onSubmit={(e) => {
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
          <div className="ask-send">
            <p id="ask-note" className="ask-note">
              Your question may be sent to an AI provider. Leave out names and ID numbers.
              {turns.length > 0 && ' Each question is answered on its own, so name the university again.'}
            </p>
            <Button type="submit" disabled={!draft.trim()} aria-disabled={blocked || undefined}>
              {wait > 0 ? `Ask again in ${wait} s` : busy ? 'Answering…' : 'Ask'}
            </Button>
          </div>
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
        </form>
        <Quota busy={busy} />
        {!stored && <p className="ask-note">This browser does not let the page keep the conversation, so a reload will lose it.</p>}
        {turns.length > 0 ? (
          <Button variant="link" onClick={reset}>New conversation</Button>
        ) : (
          <div className="ask-examples" role="group" aria-label="Example questions">
            {SUGGESTIONS.map((q) => (
              <Button key={q} variant="ghost" small aria-disabled={blocked || undefined}
                onClick={() => (submit(q), input.current?.focus())}>
                {q}
              </Button>
            ))}
          </div>
        )}
      </section>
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
  /** its words appear one after the other */
  typing: boolean
  blocked: boolean
  /** why "Ask again" is off, if it is */
  needs?: string
  onAgain: () => void
}

function Exchange({ turn, running, typing, blocked, needs, onAgain }: ExchangeProps) {
  const { answer, error } = turn
  const steps = progress(turn)
  const [source, setSource] = useState<number>()
  const written = answer && !answer.refused ? byPage(answer) : undefined
  return (
    <article id={`ask-turn-${turn.id}`} aria-labelledby={`ask-q-${turn.id}`} className="ask-turn">
      <h2 id={`ask-q-${turn.id}`}>{turn.query}</h2>

      <div className="ask-said">
        {answer?.used_pasted_text && <p className="ask-unverified">Not verified: this answer uses text you pasted</p>}
        {answer && (written ? (
          <div className={typing ? 'is-typing' : undefined}>
            <AnswerText {...written} at={source} onSource={setSource} />
          </div>
        ) : (
          <p className="ask-refused">{answer.coverage?.message ?? answer.text}</p>
        ))}
        {answer?.coverage && answer.coverage.links.length > 0 && (
          <ul className="ask-links">
            {answer.coverage.links.map((l) => <li key={l.url}><OutLink url={l.url}>{l.title}</OutLink></li>)}
          </ul>
        )}
        {answer?.refused && (
          <div className="ask-refusal">
            <p className="ask-note">Without an official answer, we do not guess.</p>
            <Button to="/check" variant="ghost" small>Check my eligibility</Button>
          </div>
        )}
        {answer && !answer.refused && (
          <p className="ask-note">
            {answer.cached && 'This answer was written earlier for the same question. '}
            {answer.quoted && 'These are quoted passages, not a written answer. '}
            Check the official page before you rely on it.
          </p>
        )}
        {/* with a model and details the agent answers; a one-shot reply cannot see them */}
        {answer && turn.used === 'profile' && answer.answered_by === 'oneshot' && (
          <p className="ask-note">Your details were not used: only a written answer can use them, and none is available right now.</p>
        )}

        {(error || (!running && !answer)) && (
          <div className="ask-failed">
            {error ? <p role="alert">{error.message}</p> : <p>This answer was interrupted.</p>}
            <Button variant="ghost" small aria-disabled={blocked || !!needs || undefined} onClick={onAgain}>
              Ask again
            </Button>
            {needs && <p className="ask-note">{needs}</p>}
          </div>
        )}

        {(running || steps.length > 0) && (
          // open while it runs, closed when done; the reader can open it again
          <details className="ask-process" open={running || !answer}>
            <summary>How this was answered <Icon name="down" /></summary>
            <ul>
              {steps.map((s, i) => (
                <li key={i} className={s.failed ? 'is-failed' : 'is-done'}>
                  <Icon name={s.failed ? 'not_met' : 'meets'} />
                  <span>{line(s)}</span>
                </li>
              ))}
              {running && (
                <li>
                  <span aria-hidden="true" className="ask-spin m-spin" />
                  <span>{steps.length ? 'Working…' : 'Sending your question…'}</span>
                </li>
              )}
              {answer && <li><span /><span>{answer.usage.llm_calls} {answer.usage.llm_calls === 1 ? 'call' : 'calls'} to the AI model</span></li>}
            </ul>
            {turn.chunks && turn.chunks.length > 0 && (
              <details className="ask-passages">
                <summary>Show the passages searched <Icon name="down" /></summary>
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
        {answer && turn.requestId && <Feedback key={turn.requestId} requestId={turn.requestId} />}
      </div>

      {written && written.pages.length > 0 && <Sources answer={answer!} pages={written.pages} at={source} id={turn.id} />}
    </article>
  )
}

/** The pages an answer names, beside it (below it on a phone). */
function Sources({ answer, pages, at, id }: { answer: Answer; pages: ReturnType<typeof byPage>['pages']; at?: number; id: number }) {
  const current = useRef<HTMLLIElement>(null)
  // on a phone the list is below the answer: bring the picked source into view ('nearest' does not move it otherwise)
  useEffect(() => {
    if (at) current.current?.scrollIntoView?.({ block: 'nearest' })
  }, [at])
  return (
    <section aria-labelledby={`ask-s-${id} ask-q-${id}`} className="ask-sources">
      <h3 id={`ask-s-${id}`}>{pages.length > 1 ? 'Sources' : 'Source'}</h3>
      <ol>
        {pages.map((p, i) => {
          const url = safeLink(p.url)
          const parts = [...new Set(answer.citations.filter((c) => c.url === p.url && c.section_path && c.section_path !== c.title).map((c) => c.section_path))]
          return (
            <li key={i} ref={at === i + 1 ? current : undefined} aria-current={at === i + 1 || undefined}>
              <span className="ask-number" aria-hidden="true">{i + 1}</span>
              <div>
                <b>{p.title}</b>
                {url && <span>{CHAT.from[url.hostname] ?? url.hostname}</span>}
                {parts.map((x) => <span key={x}>{x}</span>)}
                {/* a pasted text and an address outside the registry have no page to open */}
                {url && <OutLink url={p.url}>Open the official page</OutLink>}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
