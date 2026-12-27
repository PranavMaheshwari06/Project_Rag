// The start-up screen, and the gate that shows it in front of screens that need the API: a student sleeps and dreams of
// Germany until the server is awake, then the screen opens by itself. The steps follow the real /ready stage; there is no
// progress number because the server does not send one.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { carried, MAX_QUERY } from '../ask/draft'
import { WAKING } from '../content/waking'
import { useReducedMotion } from '../design/motion'
import { CITIES } from '../stage/cities'
import Sight from '../stage/Sight'
import Stage3D, { type StageState } from '../stage/Stage'
import { Button } from '../ui/primitives'
import { useServerReady, type Stage } from './useServerReady'
import './waking.css'

const AT: Record<Stage, number> = { asleep: 0, starting: 1, loading_models: 2, failed: 2, ready: 3 }
export const DREAMS = ['Munich', 'Berlin', 'Stuttgart', 'Dresden', 'Aachen'].map((name) => CITIES.findIndex((c) => c.city === name))
const DREAM_MS = 3000
export const OPEN_MS = 2000 // time to read "Good morning"

type Props = { stage: Stage; to: string; since: number; onRetry: () => void; onType?: () => void }

export default function Waking({ stage, to, since, onRetry, onType }: Props) {
  const page = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()
  const state = stage === 'ready' || stage === 'failed' ? stage : 'waiting'
  const at = AT[stage]
  const [now, setNow] = useState(Date.now)
  const [dream, setDream] = useState(0)
  const [flat, setFlat] = useState(false)
  const [question, setQuestion] = useState(carried.question)
  const [held] = useState(carried.question ? WAKING.held.typed : WAKING.held.empty) // the label stays while one types
  useEffect(() => {
    setNow(Date.now()) // also the exact moment it became ready or failed
    if (state !== 'waiting') return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [state])
  // five cities, each once, while the slow step runs
  const dreaming = stage === 'loading_models'
  useEffect(() => {
    if (!dreaming || still || dream === DREAMS.length - 1) return
    const id = setTimeout(() => setDream(dream + 1), DREAM_MS)
    return () => clearTimeout(id)
  }, [dreaming, still, dream])
  useEffect(() => {
    document.title = `${to} · MastersGapDE`
  }, [to])
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  const city = CITIES[DREAMS[state === 'ready' ? 0 : dream]]
  const title = state === 'ready' ? WAKING.title.ready(to) : WAKING.title[state]

  return (
    <div className={`waking${state === 'ready' ? '' : ' night'}`} ref={page}>
      <Stage3D page={page} scenes={{ wake: { at: state === 'ready' ? 4 : at, stop: state === 'failed', city: DREAMS[state === 'ready' ? 0 : dream] } }}
        onStage={(s: StageState) => setFlat(s === 'off')} />
      <div className="waking-in" data-scene="wake" data-night={state === 'ready' ? undefined : ''}>
        <div className="waking-text">
          <h1 id="screen-title">{title}</h1>
          <p key={state} className="waking-lead" role={state === 'failed' ? 'alert' : undefined}>{WAKING.text[state]}</p>
          <ol aria-label="Start-up progress" className="waking-steps">
            {WAKING.steps.map(([name, note], i) => {
              const is = i < at || state === 'ready' ? 'done' : i > at ? undefined : state === 'failed' ? 'stop' : 'now'
              return (
                <li key={name} data-at={is} aria-current={is === 'now' ? 'step' : undefined}>
                  <b>{name}</b>
                  {is === 'done' && <span className="sr-only"> (done)</span>}
                  {is === 'stop' && <span className="sr-only"> (stopped)</span>}
                  <span className="waking-note">{note}</span>
                </li>
              )
            })}
          </ol>
          <p className="waking-time">{state === 'waiting' ? WAKING.time.waiting(seconds, dreaming) : WAKING.time[state](seconds)}</p>
          {/* each stage once, not every second */}
          <p role="status" className="sr-only">{state === 'waiting' ? WAKING.steps[at][0] : state === 'ready' ? title : ''}</p>
          {state === 'failed' && <Button onClick={onRetry}>Try again</Button>}
          {to === 'Ask' && (
            <div className="waking-held">
              <label htmlFor="waking-q">{held}</label>
              <textarea id="waking-q" className="input" rows={2} autoComplete="off" maxLength={MAX_QUERY} value={question} onFocus={onType}
                onChange={(e) => {
                  setQuestion(e.target.value)
                  carried.question = e.target.value // in memory only; Ask puts it into its own box, unsent
                  onType?.()
                }} />
            </div>
          )}
          <p className="waking-example"><Button to="/example" variant="link">{WAKING.example[0]}</Button> <span>{WAKING.example[1]}</span></p>
        </div>
        <div className="waking-dream">
          <div className="waking-slot" data-slot aria-hidden="true">{flat && <Sight blocks={city.blocks} />}</div>
          <p>{state !== 'waiting' ? WAKING.dream[state] : dreaming ? WAKING.dream.of(city.sight, city.city) : WAKING.dream.first}</p>
        </div>
      </div>
    </div>
  )
}

/** Renders `children` once the API is ready. Nothing for the first 800 ms, so a warm server never flashes the start-up
 * screen; after that the start-up screen, which says "Good morning" for a moment and then opens the screen by itself. */
export function NeedsServer({ to, children }: { to: string; children: ReactNode }) {
  const { stage, show, since, retry } = useServerReady()
  const [go, setGo] = useState(false)
  const [typed, setTyped] = useState(0)
  const awake = stage === 'ready' && show
  useEffect(() => { // not under the hands of someone who is typing: the time starts again with each key
    if (!awake) return
    const id = setTimeout(() => setGo(true), OPEN_MS)
    return () => clearTimeout(id)
  }, [awake, typed])
  useEffect(() => {
    if (show && to === 'Ask') import('../ask/Ask').catch(() => {}) // there before the page opens, so no key is lost in between
  }, [show, to])
  // the start-up screen goes away: start the reader at the new one, once it (and the h1 that labels main) is rendered
  useEffect(() => {
    if (!go) return
    scrollTo(0, 0)
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [go])
  if (stage === 'ready' && (!show || go)) return children
  if (!show) return null
  const again = () => {
    retry()
    document.getElementById('main')?.focus({ preventScroll: true }) // the button goes away
  }
  return <Waking stage={stage} to={to} since={since} onRetry={again} onType={() => setTyped((n) => n + 1)} />
}
