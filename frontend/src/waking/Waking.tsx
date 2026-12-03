// The Waking screen (canvas board "Waking the server") and the gate that shows it in front of screens that need the
// API. The steps follow the real /ready stage; there is no progress number because the server does not send one.
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Card, Eyebrow } from '../ui/primitives'
import { useServerReady, type Stage } from './useServerReady'
import './waking.css'

const STEPS = [
  ['Waking the server', 'Your visit sends the wake-up call.'],
  ['Starting the service', 'The app comes online.'],
  ['Loading the search models', 'They find and rank official pages. This is the slow part.'],
  ['Ready', 'Checks and questions both work.'],
] as const

const AT: Record<Stage, number> = { asleep: 0, starting: 1, loading_models: 2, failed: 2, ready: 3 }

// the decorative status card: model sizes are the two models the API loads (bge-small, bge-reranker-base)
const MODELS = [
  ['Page finder', '130 MB'],
  ['Page ranker', '1.1 GB'],
] as const
const PILL: Record<Stage, string> = { asleep: 'Asleep', starting: 'Waking', loading_models: 'Waking', ready: 'Ready', failed: 'Stopped' }
const NOTE: Record<Stage, string> = {
  asleep: 'Sending a wake-up request',
  starting: 'Starting the service',
  loading_models: 'Loading the models',
  ready: 'Accepting requests',
  failed: 'Start-up stopped',
}

type Props = { stage: Stage; to: string; since: number; onContinue: () => void; onRetry: () => void }

export default function Waking({ stage, to, since, onContinue, onRetry }: Props) {
  const ready = stage === 'ready'
  const failed = stage === 'failed'
  const at = AT[stage]
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now()) // also the exact moment it became ready or failed
    if (ready || failed) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [ready, failed])
  useEffect(() => {
    document.title = `${to} · MastersGapDE`
  }, [to])
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  const models = ready ? 'is-done' : stage === 'loading_models' ? 'is-loading' : ''

  return (
    <div className="waking">
      <div className="waking-glow m-breathe" aria-hidden="true" />

      <Card className="waking-status" aria-hidden="true">
        <div className="waking-row">
          <span className="mono waking-label">Live status</span>
          <span className={`waking-pill is-${stage}`}>
            <span className="waking-pill-dot" />
            {PILL[stage]}
          </span>
        </div>
        <div className="waking-col">
          <span className="waking-small">Service</span>
          <svg viewBox="0 0 300 48" className="waking-beat">
            <line x1="0" y1="24" x2="300" y2="24" className="waking-beat-base" />
            {stage === 'asleep' || failed ? (
              <line x1="0" y1="24" x2="300" y2="24" className="waking-beat-off" />
            ) : (
              <g className="waking-beat-on">
                <path d="M0 24H48L54 8L61 40L67 24H148L154 8L161 40L167 24H248L254 8L261 40L267 24H348L354 8L361 40L367 24H400" />
              </g>
            )}
          </svg>
        </div>
        <div className="waking-col">
          <span className="waking-small">Search models, loading into memory</span>
          {MODELS.map(([name, size]) => (
            <div key={name} className="waking-model">
              <div className="waking-row">
                <span>{name}</span>
                <span className="mono waking-label">{size}</span>
              </div>
              <div className={`waking-bar ${models}`}>
                <div />
              </div>
            </div>
          ))}
        </div>
        <div className="mono waking-note">{NOTE[stage]}</div>
      </Card>

      <div className="waking-main">
        <div className="waking-col">
          <Eyebrow>{ready ? 'Start-up complete' : failed ? 'Start-up stopped' : `Start-up · step ${at + 1} of 4`}</Eyebrow>
          <h1 id="screen-title" className="serif waking-title">
            {ready ? 'Ready. You can start now.' : failed ? 'The server could not start.' : 'Starting up. This takes a moment.'}
          </h1>
          {failed ? (
            <p role="alert" className="waking-copy">
              The server could not start. Please try again in a minute. The example report and your tracker still work.
            </p>
          ) : (
            <p className="waking-copy">
              You see this screen only when MastersGapDE has been idle for a while. We pause it when nobody is using it,
              which keeps it free for everyone. It is starting up for you now, and this page shows when it is ready.
            </p>
          )}
        </div>
        <ol aria-label="Start-up progress" className="waking-steps">
          {STEPS.map(([title, note], i) => {
            const done = i < at || ready
            const current = i === at && !ready && !failed
            return (
              <li key={title} aria-current={current ? 'step' : undefined} data-done={done}>
                <div className="waking-track">
                  <div className="waking-dot">
                    {current && <span className="waking-spin m-spin" aria-hidden="true" />}
                    <span className={`waking-mark${done ? ' is-done' : current ? ' is-current' : ''}`} aria-hidden="true">
                      {done ? '✓' : ''}
                    </span>
                  </div>
                  {i < STEPS.length - 1 && <div className="waking-line">{done && <div className="m-grow-y" />}</div>}
                </div>
                <div className="waking-step">
                  <strong className={done || current ? '' : 'is-later'}>{title}</strong>
                  <span>{note}</span>
                </div>
              </li>
            )
          })}
        </ol>
        <div className="waking-actions">
          {ready && (
            <span className="m-pop">
              <Button onClick={onContinue}>Continue to {to}</Button>
            </span>
          )}
          {failed && <Button onClick={onRetry}>Try again</Button>}
          <span className="mono waking-elapsed num">{ready ? `Started in ${seconds} s` : failed ? '' : `${seconds} s so far`}</span>
          <span role="status" className="sr-only">
            {failed ? '' : STEPS[at][0]}
          </span>
        </div>
      </div>

      <Card as="section" aria-label="While you wait" className="waking-aside">
        <div className="waking-col">
          <strong>While you wait</strong>
          <span className="waking-small">These two work right away, without the server.</span>
        </div>
        <div className="waking-links">
          <Button to="/example" variant="ghost" small>
            See an example report
          </Button>
          <Button to="/tracker" variant="ghost" small>
            Open your tracker
          </Button>
        </div>
      </Card>
    </div>
  )
}

/** Renders `children` once the API is ready. Nothing for the first 800 ms, so a warm server never flashes Waking;
 * after that the Waking screen, which stays on Ready until the visitor continues (no content jumps under them). */
export function NeedsServer({ to, children }: { to: string; children: ReactNode }) {
  const { stage, show, since, retry } = useServerReady()
  const [go, setGo] = useState(false)
  // the button goes away: start the reader at the new screen, once it (and the h1 that labels main) is rendered
  useEffect(() => {
    if (go) document.getElementById('main')?.focus()
  }, [go])
  if (stage === 'ready' && (!show || go)) return children
  if (!show) return null
  return <Waking stage={stage} to={to} since={since} onContinue={() => setGo(true)} onRetry={retry} />
}
