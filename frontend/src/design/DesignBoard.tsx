// Dev-only /design: every shared part with the real tokens, so axe and the eye can check them in one place.
// App mounts it only when import.meta.env.DEV, so it is not in the production bundle or route list.
import { useEffect, useState, type CSSProperties } from 'react'
import Scene, { type Bridge } from '../scene/Scene'
import { VIEW, type ViewName } from '../scene/config'
import { Plank, type Kind } from '../ui/icons'
import { AnswerSheet, Choices, Field, LinkRow } from '../ui/parts'
import { Button, Card, Eyebrow, Meter, Pill, QuoteHighlight, StatusChip, type Status } from '../ui/primitives'
import { Toast, useToast } from '../ui/Toast'
import { PauseButton, useLoop, usePause } from './motion'
import './design-board.css'

// [token, name, use, sample text token]; the value shown is read from tokens.css at runtime, contrast is in tokens.test.ts
const SWATCHES = [
  ['--paper', 'Paper', 'Page background', '--ink'],
  ['--fill', 'Fill', 'A second area', '--ink'],
  ['--ink', 'Ink', 'Text', '--paper'],
  ['--muted', 'Muted', 'Secondary text, outlines', '--paper'],
  ['--sky', 'Sky', 'Header, footer, scene', '--on-sky'],
  ['--sign', 'Sign', 'The main action', '--on-sign'],
  ['--mark', 'Mark', 'A sentence from an official page', '--on-mark'],
  ['--ok', 'Meets', 'Status', '--paper'],
  ['--no', 'Does not meet', 'Status', '--paper'],
  ['--you', 'You can answer', 'Status', '--paper'],
  ['--uni', 'University decides', 'Status', '--paper'],
] as const

const RESULTS: [Kind, Status, string, string][] = [
  ['meets', 'meets', 'You meet this requirement.', 'meets'],
  ['not_met', 'does_not_meet', 'Below the minimum, by the margin shown.', 'does_not_meet'],
  ['you', 'need_details', 'One missing fact. Add it and check again.', 'unknown (missing input)'],
  ['others', 'university_decides', 'No published rule to compute.', 'unknown (judgement) / not_published'],
]

// made-up bridges in the shape of the example report: m meets, y you can answer, n not met, o the university decides
const KINDS: Record<string, Kind> = { m: 'meets', y: 'you', n: 'not_met', o: 'others' }
const bridge = (university: string, sign: [string, string], planks: string): Bridge => ({
  slug: university,
  university,
  sign,
  planks: [...planks].map((k, i) => ({ id: String(i), kind: KINDS[k] })),
})
const EXAMPLE = [
  bridge('TUM', ['TUM', 'Informatics'], 'mmmyynoo'),
  bridge('Saarland University', ['Saarland', 'Data Science and AI'], 'mmyyyynnooooo'),
  bridge('RWTH Aachen', ['RWTH Aachen', 'Data Science'], 'myyyoo'),
  bridge('TU Darmstadt', ['TU Darmstadt', 'Computer Science'], 'myyyyyoo'),
  bridge('University of Stuttgart', ['Stuttgart', 'Computer Science'], 'myyooo'),
]
const BRIDGES: Record<string, Bridge[]> = {
  'Five bridges': EXAMPLE,
  'One finished bridge': [bridge('KIT', ['KIT', 'Computer Science'], 'mmmmmm')],
  'Two, one not checked yet': [EXAMPLE[0], bridge('TU Dresden', ['TU Dresden', 'Computational Modeling'], '')],
  'No bridge': [],
}

/** the 3D scene with its views and states, and what it costs on the device in your hand */
function SceneDemo() {
  const [set, setSet] = useState('Five bridges')
  const [view, setView] = useState<ViewName>('home')
  const [picked, setPicked] = useState<{ slug: string; plank?: string }>()
  const [cost, setCost] = useState('')
  const bridges = BRIDGES[set]
  useEffect(() => {
    // frame times while the page is open; the slowest are what a stutter feels like
    let frame = 0, last = 0, times: number[] = []
    const at = (name: string) => {
      const [mark] = performance.getEntriesByName(name)
      return mark ? `${(mark.startTime / 1000).toFixed(1)} s` : 'not yet'
    }
    const tick = (t: number) => {
      if (last) times.push(t - last)
      last = t
      if (times.length >= 120) {
        const sorted = [...times].sort((a, b) => a - b)
        setCost(`Still picture: ${at('scene-picture')}. First 3D frame: ${at('scene-3d')}. Last 120 frames: middle ${sorted[60].toFixed(0)} ms, slowest ${sorted[119].toFixed(0)} ms.`)
        times = []
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <section aria-labelledby="sc" className="board-section">
      <h2 id="sc">The scene</h2>
      <div className="board-scene">
        <Scene bridges={bridges} selected={picked?.slug} plank={picked?.plank} view={view} onPick={(slug, plank) => setPicked({ slug, plank })} />
      </div>
      <p className="board-caption" data-testid="scene-cost">{cost || 'Measuring…'}</p>
      <div className="board-row">
        {Object.keys(BRIDGES).map((name) => (
          <Button key={name} variant="ghost" small aria-pressed={set === name} onClick={() => { setSet(name); setPicked(undefined) }}>{name}</Button>
        ))}
      </div>
      <div className="board-row">
        {(Object.keys(VIEW) as (keyof typeof VIEW)[]).filter((v) => v !== 'plank').map((v) => (
          <Button key={v} variant="ghost" small aria-pressed={view === v} onClick={() => setView(v as ViewName)}>{`View: ${v}`}</Button>
        ))}
      </div>
      <div className="board-row">
        <Button variant="ghost" small aria-pressed={!picked} onClick={() => setPicked(undefined)}>Visit all</Button>
        {bridges.map((b) => (
          <Button key={b.slug} variant="ghost" small aria-pressed={picked?.slug === b.slug} onClick={() => setPicked({ slug: b.slug })}>{`Go to ${b.sign[0]}`}</Button>
        ))}
      </div>
    </section>
  )
}

const box = (w: string, h: string, bg: string, radius = 'var(--r-6)'): CSSProperties => ({
  display: 'block',
  width: w,
  height: h,
  borderRadius: radius,
  background: `var(${bg})`,
})

// [name, timing, what it shows, class, demo style]; "hl" is the highlighter itself
const MOTIONS: [string, string, string, string, CSSProperties | null][] = [
  ['Rise', '700 ms', 'A new section or row arrives.', 'm-rise', box('120px', '28px', '--ink')],
  ['Pop', '500 ms', 'A result is decided (a status chip lands).', 'm-pop', box('36px', '36px', '--ok', '50%')],
  ['Bar to the line', '900 ms', 'Your value grows towards the university’s minimum.', 'm-grow-x', box('180px', '10px', '--no')],
  ['Highlighter sweep', '900 ms', 'This sentence came from an official page.', 'hl', null],
  ['Working', 'loops while busy', 'A real server step is running.', 'm-spin', {
    ...box('22px', '22px', '--paper', '50%'),
    border: 'var(--ring) solid var(--spin-track)',
    borderTopColor: 'var(--ink)',
  }],
  ['Pulse', '1.6 s, loops', 'The server is waking; stops when ready.', 'm-ring', box('28px', '28px', '--sign', '50%')],
  ['Slide in', '450 ms', 'A source is read, a step completes.', 'm-slide', box('150px', '28px', '--blue')],
  ['Fade', '700 ms', 'A panel swaps for the next one.', 'm-fade', box('120px', '28px', '--muted')],
]

export default function DesignBoard() {
  const [values, setValues] = useState<Record<string, string>>({})
  const [round, setRound] = useState(0)
  const [paused, togglePause] = usePause()
  const { toast, show } = useToast()
  const [country, setCountry] = useState('')
  const [gre, setGre] = useState('')
  // explanatory demos replay every 3.2 s (remounting restarts the CSS animation); none with reduced motion or paused
  useLoop(() => setRound((r) => r + 1), 3200, paused)

  useEffect(() => {
    document.title = 'Design system · MastersGapDE'
    const css = getComputedStyle(document.documentElement)
    setValues(Object.fromEntries(SWATCHES.map(([t]) => [t, css.getPropertyValue(t).trim().toUpperCase()])))
  }, [])
  const demoToast = () => show('This is the toast: confirms an action, gone in 3 s')

  return (
    <div className="board">
      <div className="board-intro">
        <Eyebrow>Day and night follow the system setting</Eyebrow>
        <h1 id="screen-title">
          The system behind every screen.
        </h1>
        <p className="board-lead">
          Yellow has two meanings: a sign you can press, and a sentence from an official page.
        </p>
      </div>

      <SceneDemo />

      <section aria-labelledby="col" className="board-section">
        <h2 id="col">
          Colour
        </h2>
        <div className="board-grid board-grid-200">
          {SWATCHES.map(([token, name, use, ink]) => (
            <Card key={token} className="swatch">
              <div className="swatch-chip" style={{ background: `var(${token})` }}>
                <span className="serif swatch-sample" style={{ color: `var(${ink})` }}>
                  Aa
                </span>
              </div>
              <div className="swatch-text">
                <strong>{name}</strong>
                <span className="mono board-caption">
                  {values[token]}
                </span>
                <span className="board-note">{use}</span>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <Card as="section" aria-labelledby="typ" className="board-panel">
        <h2 id="typ">
          Type
        </h2>
        <div className="board-grid board-grid-320">
          <div className="board-stack">
            <Eyebrow>Headings and signs: Road Sign</Eyebrow>
            <span className="serif type-display">Can you apply?</span>
          </div>
          <div className="board-stack">
            <Eyebrow>Everything else: Atkinson Hyperlegible Next</Eyebrow>
            <span className="type-body">
              Add your degree, grades and test scores. One idea per sentence, about 20 words at most.
            </span>
          </div>
        </div>
      </Card>

      <section aria-labelledby="st" className="board-section">
        <h2 id="st">
          Four results: plank, icon, word and colour together
        </h2>
        <Card>
          <table className="board-table">
            <thead>
              <tr>
                <th scope="col">Shown</th>
                <th scope="col">What it means for you</th>
                <th scope="col">Engine value</th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map(([kind, status, meaning, engine]) => (
                <tr key={status}>
                  <td>
                    <span className="board-row">
                      <Plank kind={kind} />
                      <StatusChip status={status} />
                    </span>
                  </td>
                  <td>{meaning}</td>
                  <td className="mono">{engine}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <Card as="section" aria-labelledby="btn" className="board-panel">
        <h2 id="btn">
          Controls
        </h2>
        <div className="board-row">
          <Button onClick={demoToast}>Primary action</Button>
          <Button variant="ghost" onClick={demoToast}>
            Secondary
          </Button>
          <Button variant="ghost" small onClick={demoToast}>
            Small
          </Button>
          <Button variant="link" onClick={demoToast}>
            Underlined
          </Button>
          <Button disabled>Not now</Button>
          <Pill>Pill label</Pill>
        </div>
        <p className="board-caption">
          Every target is at least 44 px. A button goes down when pressed.
        </p>
      </Card>

      <Card as="section" aria-labelledby="qu" className="board-panel">
        <h2 id="qu">Questions: open, answered, wrong</h2>
        <Field id="demo-country" label="Country of your degree" answered={country !== ''} hint="It decides which rules apply to you.">
          {(input) => (
            <select {...input} value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">Choose your country</option>
              <option>India</option>
            </select>
          )}
        </Field>
        <Field id="demo-grade" label="Your grade" answered error="Enter a number, like 8.1, or leave it empty.">
          {(input) => <input {...input} defaultValue="eight" />}
        </Field>
        <Choices id="demo-gre" label="GRE General Test" options={[['taken', 'I took it'], ['none', 'I have none']]} value={gre} onChange={setGre} />
      </Card>

      <section aria-labelledby="an" className="board-section">
        <h2 id="an">Answer sheet</h2>
        <AnswerSheet
          question="Do I need APS for TUM?"
          sources={<LinkRow links={[{ url: 'https://www.tum.de/en/', text: 'Technical University of Munich' }, { url: 'https://not-in-the-registry.example/', text: 'An address we do not know' }]} />}
        >
          <p>A made-up answer that shows the three areas.</p>
        </AnswerSheet>
      </section>

      <Card as="section" aria-labelledby="ev" className="board-panel">
        <h2 id="ev">
          Evidence
        </h2>
        <blockquote className="board-quote">
          <QuoteHighlight>
            Applicants with a Degree from Bangladesh, China, India, Iran or Pakistan have to submit a GRE (General)
            Test. Quantitative reasoning: 164 Analytical writing: 4.0
          </QuoteHighlight>
        </blockquote>
        <Meter label="GRE quantitative" value={166} min={164} lo={130} hi={170} meets text="166 · 164 needed" />
        <Meter label="GRE writing" value={3.5} min={4} lo={0} hi={6} meets={false} text="3.5 · 4.0 needed" />
      </Card>

      <section aria-labelledby="mo" className={`board-section${paused ? ' is-paused' : ''}`}>
        <div className="board-row board-row-between">
          <h2 id="mo">
            Motion: every movement shows something real
          </h2>
          <PauseButton paused={paused} onToggle={togglePause} />
        </div>
        <div className="board-grid board-grid-260">
          {MOTIONS.map(([name, time, shows, cls, style]) => (
            <Card as="article" key={name} className="motion-card">
              <div className="motion-stage" aria-hidden="true">
                {style ? (
                  <span key={cls.startsWith('m-spin') || cls.startsWith('m-ring') ? cls : round} className={cls} style={style} />
                ) : (
                  <QuoteHighlight key={round}>a quoted sentence</QuoteHighlight>
                )}
              </div>
              <div className="board-row board-row-between">
                <strong>{name}</strong>
                <span className="mono board-caption">{time}</span>
              </div>
              <span className="board-note">{shows}</span>
            </Card>
          ))}
        </div>
        <ul className="board-rules">
          <li>Only transform and opacity move (plus the highlight’s width and a drawn stroke).</li>
          <li>UI changes take 160–240 ms; explainer beats 600–900 ms.</li>
          <li>Explanatory loops run while the page is open and have a Pause control. No replay buttons anywhere.</li>
          <li>With reduced motion turned on, every sequence shows its final frame and nothing loops.</li>
        </ul>
      </section>
      <Toast toast={toast} />
    </div>
  )
}
