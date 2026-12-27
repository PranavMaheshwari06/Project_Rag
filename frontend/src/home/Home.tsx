// The home page: what the check does, shown on one example student from the first screen to the last. Everything on it comes
// from files in the build, so it works while the server sleeps, and all of it is in words: the 3D behind it only shows it.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { getReady } from '../api/client'
import { CLOSE, FAQ, FULL, HERO, HOW, CHAT, NUMBERS } from '../content/home'
import { useMedia, useReducedMotion } from '../design/motion'
import home from '../generated/home.json'
import type { SceneName, Scenes } from '../stage/layouts'
import Stage, { type StageState } from '../stage/Stage'
import { OutLink } from '../ui/parts'
import { Button, QuoteHighlight } from '../ui/primitives'
import Chat from './Chat'
import Cities, { STOPS } from './Cities'
import FullCheck, { halfStep, KINDS, stepAt } from './FullCheck'
import Journey, { useTrip } from './Journey'
import { fill } from './numbers'
import './home.css'

const ENGLISH = home.requirements.find((r) => r.id === 'english')!
const GAP = KINDS.indexOf('not_met')
let ran = false // the sections were held in this tab: Back finds the page as long as it was

const Head = ({ id, title, text, children }: { id: string; title: string; text: string; children?: ReactNode }) => (
  <div className="wrap head">
    {children}
    <h2 id={id} tabIndex={-1}>{title}</h2>
    <p className="lead">{fill(text)}</p>
  </div>
)
const Actions = () => (
  <div className="actions">
    <Button to="/check">Check my profile</Button>
    <Button to="/ask" variant="ghost">Ask a question</Button>
  </div>
)

/** which of the numbers stands at the middle of the screen */
function useMiddle() {
  const list = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const items = [...list.current!.children]
    const watch = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && setAt(items.indexOf(e.target))), { rootMargin: '-50% 0px' })
    items.forEach((li) => watch.observe(li))
    return () => watch.disconnect()
  }, [])
  return { list, at }
}

export default function Home() {
  const page = useRef<HTMLDivElement>(null)
  const still = useReducedMotion(), tall = useMedia('(min-height: 660px)')
  const [stage, setStage] = useState<StageState>('waiting')
  // two sections hold still while the reader scrolls through them; on low screens and with less motion they are plain lists
  const [holds, setHolds] = useState(ran)
  const pinned = holds && !still && tall
  const [city, setCity] = useState(0)
  const [half, setHalf] = useState(0)
  const trip = useTrip(stage)
  const numbers = useMiddle()
  const { now, laid } = stepAt(half)

  const onStage = useCallback((state: StageState) => {
    setStage(state)
    if (state === 'waiting') return
    // the 3D comes after the page: a reader who has already reached these sections keeps the lists they are reading
    ran = state === 'on' && (ran || page.current!.querySelector('.cities')!.getBoundingClientRect().top >= innerHeight)
    setHolds(ran)
  }, [])
  const onScroll = (name: SceneName, done: number) => {
    if (name === 'cities') setCity(Math.min(STOPS.length - 1, Math.floor(done * STOPS.length)))
    if (name === 'long') setHalf(halfStep(done))
  }
  useEffect(() => {
    document.title = 'MastersGapDE'
    // wakes a sleeping server early, for whoever goes on to Check or Ask. Nothing here waits for the answer
    const leave = new AbortController()
    getReady({ signal: leave.signal }).catch(() => {})
    return () => leave.abort()
  }, [])

  const scenes: Partial<Scenes> = {
    hero: trip.scene,
    cities: { lit: city },
    long: { kinds: pinned ? KINDS.map((k, i) => (i < laid ? k : 'open')) : KINDS },
    digits: { text: fill(NUMBERS.items[numbers.at].built) },
  }
  // at the end the marker goes back to the requirement that is not met: that is the thing to do first
  const mark = !pinned ? -1 : now < KINDS.length ? now : GAP
  const { collect, sentence, compare } = HOW

  return (
    <div className={`home${stage === 'off' ? ' is-flat' : ''}${pinned ? ' is-pinned' : ''}`} ref={page}>
      <Stage page={page} scenes={scenes} mark={mark} onStage={onStage} onScroll={onScroll} />

      <section className="band hero" data-scene="hero" aria-labelledby="screen-title">
        <div className="wrap">
          <div>
            <h1 id="screen-title">{HERO.title}</h1>
            <p className="lead">{fill(HERO.text)}</p>
            <Actions />
            <p className="fine">{HERO.fine}</p>
          </div>
          <Journey {...trip} flat={stage === 'off'} />
        </div>
      </section>

      <section className="band ask" data-scene="ask" aria-labelledby="home-ask">
        <div className="wrap">
          <Head id="home-ask" title={CHAT.title} text={CHAT.text}><div className="slot" data-slot aria-hidden="true" /></Head>
          <Chat />
        </div>
      </section>

      <section className="band cities" data-scene="cities" aria-labelledby="home-cities">
        <Cities at={city} onChoose={setCity} pinned={pinned} />
      </section>

      <section className="band how-head" aria-labelledby="how">
        <Head id="how" title={HOW.title} text={HOW.text} />
      </section>
      <section className="band close-up blue" data-scene="cloud" aria-labelledby="home-collect">
        <div className="wrap">
          <div className="slot" data-slot aria-hidden="true" />
          <div className="copy">
            <p className="step">{collect.step}</p>
            <h3 id="home-collect">{collect.title}</h3>
            <p>{collect.text.flatMap((part, i) => (i < home.tum_pages.length ? [part, <OutLink key={i} url={home.tum_pages[i]}>{collect.pages[i]}</OutLink>] : [part]))}</p>
          </div>
        </div>
      </section>
      <section className="band close-up gold is-turned" data-scene="sentence" aria-labelledby="home-sentence">
        <div className="wrap">
          <div className="slot" data-slot aria-hidden="true" />
          <div className="copy">
            <p className="step">{sentence.step}</p>
            <h3 id="home-sentence">{sentence.title}</h3>
            <blockquote>
              <span className="sr-only">Quoted from the official page: </span>
              <QuoteHighlight>{ENGLISH.quote}</QuoteHighlight>
            </blockquote>
            <p>{sentence.text}</p>
            <p><OutLink url={ENGLISH.url}>{sentence.link}</OutLink></p>
          </div>
        </div>
      </section>
      <section className="band close-up green" data-scene="single" aria-labelledby="home-compare">
        <div className="wrap">
          <div className="slot" data-slot aria-hidden="true" />
          <div className="copy">
            <p className="step">{compare.step}</p>
            <h3 id="home-compare">{compare.title}</h3>
            <dl>{compare.rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{fill(value)}</dd></div>)}</dl>
            <p>{fill(compare.text)}</p>
          </div>
        </div>
      </section>

      <section className="band night long" data-scene="long" data-night aria-labelledby="home-full">
        <Head id="home-full" title={FULL.title} text={FULL.text} />
        <FullCheck pinned={pinned} half={half} />
      </section>

      <section className="band numbers" data-scene="digits" aria-labelledby="tests">
        <div className="wrap">
          <div className="slot" data-slot aria-hidden="true" />
          <div className="copy">
            <h2 id="tests" tabIndex={-1}>{NUMBERS.title}</h2>
            <p className="lead">{NUMBERS.text}</p>
            <ul ref={numbers.list}>
              {NUMBERS.items.map((n) => <li key={n.number}><b>{fill(n.number)}</b><p>{fill(n.text)}</p></li>)}
            </ul>
          </div>
        </div>
      </section>

      <section className="band faq" data-scene="calm" aria-labelledby="home-faq">
        <div className="wrap">
          <div>
            <h2 id="home-faq">{FAQ.title}</h2>
            <div className="slot" data-slot aria-hidden="true" />
          </div>
          <div>
            {FAQ.items.map(([question, answer], i) => (
              <details key={question} name="faq" open={i === 0}><summary>{question}</summary><p>{fill(answer)}</p></details>
            ))}
          </div>
        </div>
      </section>

      <section className="band closing" data-scene="close" aria-labelledby="home-close">
        <div className="wrap">
          <div>
            <h2 id="home-close">{CLOSE.title}</h2>
            <p className="lead">{CLOSE.text}</p>
          </div>
          <div>
            <ol className="plan">{CLOSE.plan.map(([verb, rest]) => <li key={verb}><b>{verb}</b> {fill(rest)}</li>)}</ol>
            <Actions />
          </div>
        </div>
        <div className="slot" data-slot aria-hidden="true" />
      </section>
    </div>
  )
}
