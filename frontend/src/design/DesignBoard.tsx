// Dev-only /design: every shared part with the real tokens, so axe and the eye can check them in one place.
// App mounts it only when import.meta.env.DEV, so it is not in the production bundle or route list.
import { useEffect, useState, type CSSProperties } from 'react'
import { Choices, Field } from '../ui/parts'
import { Button, QuoteHighlight, StatusChip, type Status } from '../ui/primitives'
import { Toast, useToast } from '../ui/Toast'
import { PauseButton, useLoop, usePause } from './motion'
import StageDemo from './StageDemo'
import './design-board.css'

// [token, name, use, sample text token]; the value shown is read from tokens.css at runtime, contrast is in tokens.test.ts
const SWATCHES = [
  ['--paper', 'Paper', 'Page background', '--ink'],
  ['--fill', 'Fill', 'A second area', '--ink'],
  ['--ink', 'Ink', 'Text', '--paper'],
  ['--muted', 'Muted', 'Secondary text, outlines', '--paper'],
  ['--deep', 'Deep', 'Header, footer', '--on-deep'],
  ['--sign', 'Sign', 'The main action', '--on-sign'],
  ['--mark', 'Mark', 'A sentence from an official page', '--on-mark'],
  ['--ok', 'Meets', 'Status', '--paper'],
  ['--no', 'Does not meet', 'Status', '--paper'],
  ['--you', 'You can answer', 'Status', '--paper'],
  ['--uni', 'University decides', 'Status', '--paper'],
] as const

const RESULTS: [Status, string, string][] = [
  ['meets', 'You meet this requirement.', 'meets'],
  ['does_not_meet', 'Below the minimum, by the margin shown.', 'does_not_meet'],
  ['need_details', 'One missing fact. Add it and check again.', 'unknown (missing input)'],
  ['university_decides', 'No published rule to compute.', 'unknown (judgement) / not_published'],
]

const box = (w: string, h: string, bg: string, radius = 'var(--r-6)'): CSSProperties => ({
  display: 'block',
  width: w,
  height: h,
  borderRadius: radius,
  background: `var(${bg})`,
})

// [name, timing, what it shows, class, demo style]; "hl" is the highlighter itself
const MOTIONS: [string, string, string, string, CSSProperties | null][] = [
  ['Pop', '500 ms', 'A result is decided (a status chip lands).', 'm-pop', box('36px', '36px', '--ok', '50%')],
  ['Highlighter sweep', '900 ms', 'This sentence came from an official page.', 'hl', null],
  ['Working', 'loops while busy', 'A real server step is running.', 'm-spin', {
    ...box('22px', '22px', '--paper', '50%'),
    border: 'var(--ring) solid var(--rule)',
    borderTopColor: 'var(--ink)',
  }],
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
        <span className="board-caption">Day and night follow the system setting</span>
        <h1 id="screen-title">
          The system behind every screen.
        </h1>
        <p className="board-lead">
          Yellow has two meanings: a sign you can press, and a sentence from an official page.
        </p>
      </div>

      <StageDemo />

      <section aria-labelledby="col" className="board-section">
        <h2 id="col">
          Colour
        </h2>
        <div className="board-grid board-grid-200">
          {SWATCHES.map(([token, name, use, ink]) => (
            <div key={token} className="card swatch">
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
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="typ" className="card board-panel">
        <h2 id="typ">
          Type
        </h2>
        <div className="board-grid board-grid-320">
          <div className="board-stack">
            <span className="board-caption">Headings and large numbers: Playfair Display</span>
            <span className="serif type-display">Can you apply?</span>
          </div>
          <div className="board-stack">
            <span className="board-caption">Everything else: Lato</span>
            <span className="type-body">
              Add your degree, grades and test scores. One idea per sentence, about 20 words at most.
            </span>
          </div>
        </div>
      </section>

      <section aria-labelledby="st" className="board-section">
        <h2 id="st">
          Four results: icon, word and colour together
        </h2>
        <div className="card">
          <table className="board-table">
            <thead>
              <tr>
                <th scope="col">Shown</th>
                <th scope="col">What it means for you</th>
                <th scope="col">Engine value</th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map(([status, meaning, engine]) => (
                <tr key={status}>
                  <td>
                    <StatusChip status={status} />
                  </td>
                  <td>{meaning}</td>
                  <td className="mono">{engine}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="btn" className="card board-panel">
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
        </div>
        <p className="board-caption">
          Every target is at least 44 px. A button goes down when pressed.
        </p>
      </section>

      <section aria-labelledby="qu" className="card board-panel">
        <h2 id="qu">Questions: empty, answered, wrong</h2>
        <Field id="demo-country" label="Country of your degree" hint="It decides which rules apply to you.">
          {(input) => (
            <select {...input} value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">Choose your country</option>
              <option>India</option>
            </select>
          )}
        </Field>
        <Field id="demo-grade" label="Your grade" error="Enter a number, like 8.1, or leave it empty.">
          {(input) => <input {...input} defaultValue="eight" />}
        </Field>
        <Choices id="demo-gre" label="GRE General Test" options={[['taken', 'I took it'], ['none', 'I have none']]} value={gre} onChange={setGre} />
      </section>

      <section aria-labelledby="ev" className="card board-panel">
        <h2 id="ev">
          Evidence
        </h2>
        <blockquote className="board-quote">
          <QuoteHighlight>
            Applicants with a Degree from Bangladesh, China, India, Iran or Pakistan have to submit a GRE (General)
            Test. Quantitative reasoning: 164 Analytical writing: 4.0
          </QuoteHighlight>
        </blockquote>
      </section>

      <section aria-labelledby="mo" className={`board-section${paused ? ' is-paused' : ''}`}>
        <div className="board-row board-row-between">
          <h2 id="mo">
            Motion: every movement shows something real
          </h2>
          <PauseButton paused={paused} onToggle={togglePause} />
        </div>
        <div className="board-grid board-grid-260">
          {MOTIONS.map(([name, time, shows, cls, style]) => (
            <article key={name} className="card motion-card">
              <div className="motion-stage" aria-hidden="true">
                {style ? (
                  <span key={cls === 'm-spin' ? cls : round} className={cls} style={style} />
                ) : (
                  <QuoteHighlight key={round}>a quoted sentence</QuoteHighlight>
                )}
              </div>
              <div className="board-row board-row-between">
                <strong>{name}</strong>
                <span className="mono board-caption">{time}</span>
              </div>
              <span className="board-note">{shows}</span>
            </article>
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
