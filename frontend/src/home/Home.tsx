// The home page: what the project does, a stored answer, the four steps and the measured numbers. It makes no request, so
// it works while the server sleeps, and every part of it says in words what the 3D scene shows.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router'
import { EXAMPLE_BRIDGES, HERO, NUMBERS, PATH, PLANKS, PROOF, TOWNS } from '../content/home'
import { useReducedMotion } from '../design/motion'
import proof from '../generated/demo/proof.json'
import programmes from '../generated/demo/programmes.json'
import Scene, { StillPicture, type Bridge, type Stage } from '../scene/Scene'
import { Plank } from '../ui/icons'
import { LinkRow } from '../ui/parts'
import { Button, QuoteHighlight, StatusChip } from '../ui/primitives'
import Chat from './Chat'
import { fill, NUM } from './numbers'
import './home.css'

export const STEP_MS = 4500
const COUNT_MS = 1600
/** the part of a place that must be on screen before the scene moves there */
const IN_VIEW = 0.3

const STEP_BRIDGES: Bridge[][] = PATH.steps.map(({ planks }) => [
  { slug: 'path', university: 'TUM', sign: PATH.sign, planks: planks.map((kind, i) => ({ id: String(i), kind })) },
])

const SHORT: Record<string, string> = { 'Saarland University': 'Saarland', 'University of Stuttgart': 'Stuttgart' }
const byUniversity = new Map<string, string[]>()
for (const [slug, { university }] of Object.entries(programmes)) byUniversity.set(university, [...(byUniversity.get(university) ?? []), slug])
const towns = [...byUniversity].map(([university, slugs]) => ({
  name: SHORT[university] ?? university,
  count: slugs.length,
  to: `/check?${new URLSearchParams(slugs.map((s) => ['programme', s]))}`,
}))

/** A number that counts up once, when it first comes into view. Screen readers get the final value at any time. */
export function CountUp({ to }: { to: number }) {
  const el = useRef<HTMLSpanElement>(null)
  const still = useReducedMotion()
  const [shown, setShown] = useState(to)
  useLayoutEffect(() => {
    if (still || typeof IntersectionObserver === 'undefined') return setShown(to)
    setShown(0)
    let frame = 0
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      seen.disconnect()
      const from = performance.now()
      const tick = (now: number) => {
        const part = Math.min(1, Math.max(0, now - from) / COUNT_MS)
        setShown(Math.round(to * (1 - (1 - part) ** 3)))
        if (part < 1) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    })
    seen.observe(el.current!)
    return () => {
      seen.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [to, still])
  return (
    <>
      <span className="sr-only">{to}</span>
      <span ref={el} aria-hidden="true">{shown}</span>
    </>
  )
}

export default function Home() {
  const go = useNavigate()
  const still = useReducedMotion()
  const hero = useRef<HTMLDivElement>(null), path = useRef<HTMLDivElement>(null)
  // One scene for the page, because building a second one takes seconds: it lives in an element of its own that moves
  // between the first picture and the four steps, whichever the reader is at.
  const [holder] = useState(() => Object.assign(document.createElement('div'), { className: 'home-scene' }))
  const [at, setAt] = useState<'hero' | 'path'>('hero')
  const [stepsInView, setStepsInView] = useState(false)
  const [stage, setStage] = useState<Stage>('waiting')
  const off = stage === 'off', acting = at === 'path' && !off
  useLayoutEffect(() => {
    const focused = holder.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
    ;(acting ? path : hero).current!.append(holder)
    focused?.focus({ preventScroll: true }) // moving an element drops the focus inside it
  }, [acting, holder])
  useEffect(() => {
    if (off || typeof IntersectionObserver === 'undefined') return
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const inView = e.intersectionRatio >= IN_VIEW, steps = e.target === path.current // isIntersecting can mean any overlap
        if (steps) setStepsInView(inView)
        if (inView) setAt(steps ? 'path' : 'hero')
      }
    }, { threshold: IN_VIEW })
    seen.observe(hero.current!)
    seen.observe(path.current!)
    return () => seen.disconnect()
  }, [off])

  // the four steps are acted out once, while they can be seen, until the reader chooses one or gets there by keyboard
  const [step, setStep] = useState(0)
  const [chosen, setChosen] = useState(false)
  useEffect(() => {
    if (!acting || !stepsInView || stage !== 'on' || still || chosen || step === PATH.steps.length - 1) return
    const next = setTimeout(() => setStep(step + 1), STEP_MS)
    return () => clearTimeout(next)
  }, [acting, stepsInView, stage, still, chosen, step])

  const openExample = useCallback(() => void go('/example'), [go])
  useEffect(() => {
    document.title = 'MastersGapDE'
  }, [])

  return (
    <div className="home">
      {createPortal(<Scene {...(acting ? { bridges: STEP_BRIDGES[step], selected: 'path', view: 'lane' } : { bridges: EXAMPLE_BRIDGES, onPick: openExample })} onStage={setStage} />, holder)}

      <section className="home-hero" aria-labelledby="screen-title">
        <div className="home-row">
          <h1 id="screen-title">{HERO.title}</h1>
          <p>{fill(HERO.text)}</p>
          <div className="home-actions">
            <Button to="/check">Check my profile</Button>
            <Button to="/ask" variant="ghost">Ask a question</Button>
            <Button to="/example" variant="link">See an example report</Button>
          </div>
        </div>
        <div className="home-hero-scene" ref={hero}>{acting && <StillPicture />}</div>
      </section>

      <section className="home-band is-filled" aria-labelledby="home-chat">
        <Chat />
      </section>

      <section className="home-band" aria-labelledby="home-path">
        <div className="home-row">
          <h2 id="home-path">{PATH.title}</h2>
          <p className="home-lead">{PATH.text}</p>
          <div className={`home-path${off ? ' is-alone' : ''}`}>
            {!off && <div className="home-path-scene" ref={path} />}
            <ol onFocus={() => setChosen(true)}>
              {PATH.steps.map((s, i) => {
                const body = (
                  <>
                    <span className="home-step-n" aria-hidden="true">{i + 1}</span>
                    <b>{s.title}</b>
                    <span>{s.text}</span>
                    <span className="home-strip" aria-hidden="true">{s.planks.map((kind, k) => <Plank key={k} kind={kind} />)}</span>
                  </>
                )
                return (
                  <li key={s.title}>
                    {/* without the 3D there is nothing to choose */}
                    {off ? <div className="home-step">{body}</div> : (
                      <button type="button" className="home-step" aria-pressed={i === step} onClick={() => { setStep(i); setChosen(true) }}>{body}</button>
                    )}
                  </li>
                )
              })}
            </ol>
          </div>
          <div className="home-actions">
            <Button to="/check">Start my check</Button>
          </div>
        </div>
      </section>

      <section className="home-band is-filled" aria-labelledby="home-planks">
        <div className="home-row">
          <h2 id="home-planks">{PLANKS.title}</h2>
          <ul className="home-key">
            {PLANKS.items.map((p) => (
              <li key={p.kind}>
                <Plank kind={p.kind} />
                <h3>{p.name}</h3>
                <p>{p.text}</p>
                <p className="home-example"><b>Example:</b> {p.example}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="home-band" aria-labelledby="home-proof">
        <div className="home-row">
          <h2 id="home-proof">{PROOF.title}</h2>
          <p className="home-lead">{PROOF.text}</p>
          <div className="home-proof">
            <div>
              <h3>{PROOF.quote}</h3>
              <blockquote>
                <span className="sr-only">Quoted from the official page: </span>
                <QuoteHighlight>{proof.quote}</QuoteHighlight>
              </blockquote>
              <LinkRow links={[{ url: proof.url, text: proof.title ?? `Official page (${new URL(proof.url).hostname})` }]} />
            </div>
            <div>
              <h3>{PROOF.means}</h3>
              <dl>
                <div><dt>{PROOF.asks}</dt><dd>{proof.label}</dd></div>
                <div><dt>{PROOF.has[0]}</dt><dd>{PROOF.has[1]}</dd></div>
                {/* the export script stops when the engine's result for this requirement is no longer "does not meet" */}
                <div><dt>{PROOF.result[0]}</dt><dd><StatusChip status="does_not_meet" label={PROOF.result[1]} still /></dd></div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      <section className="home-band is-filled" aria-labelledby="home-towns">
        <div className="home-row">
          <h2 id="home-towns">{fill(TOWNS.title)}</h2>
          <p className="home-lead">{TOWNS.text}</p>
          <ul className="home-towns">
            {towns.map((t) => (
              <li key={t.name}>
                <Link className="town" to={t.to}>
                  <b>{t.name}</b>
                  <span>{t.count} {t.count === 1 ? 'programme' : 'programmes'}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="home-band" aria-labelledby="home-numbers">
        <div className="home-row">
          <h2 id="home-numbers">{NUMBERS.title}</h2>
          <p className="home-lead">{NUMBERS.text}</p>
          <ul className="home-numbers">
            {NUMBERS.items.map((n) => (
              <li key={n.value}>
                <strong><CountUp to={NUM[n.value]} /> <small>{fill(n.of)}</small></strong>{' '}
                <span>{fill(n.text)}</span>
              </li>
            ))}
          </ul>
          <p className="home-lead">{fill(NUMBERS.note)}</p>
        </div>
      </section>
    </div>
  )
}
