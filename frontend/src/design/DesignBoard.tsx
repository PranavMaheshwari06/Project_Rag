// Dev-only /design: mirrors the canvas "Design system and motion" board with the real primitives and tokens.
// App mounts it only when import.meta.env.DEV, so it is not in the production bundle or route list.
import { useEffect, useState, type CSSProperties } from 'react'
import { Button, Card, Eyebrow, Meter, Pill, QuoteHighlight, StatusChip, type Status } from '../ui/primitives'
import { Toast, useToast } from '../ui/Toast'
import { PauseButton, useLoop, usePause } from './motion'
import './design-board.css'

// [token, name, use, sample text token, contrast note]; the value shown is read from tokens.css at runtime
const SWATCHES = [
  ['--bg', 'Ink', 'Page background', '--fg', '17.9 : 1 text'],
  ['--s1', 'Surface', 'Cards and panels', '--fg', ''],
  ['--fg', 'Text', 'Headings and body', '--bg', '17.9 : 1'],
  ['--muted', 'Muted', 'Secondary text', '--bg', '9.0 : 1 on ink'],
  ['--faint', 'Faint', 'Captions, the faintest text', '--bg', '5.6 : 1 on surface'],
  ['--hl', 'Highlight', 'Official sentence, main action', '--hl-ink', '13.5 : 1 with ink text'],
  ['--blue', 'Glow blue', 'Background light only', '--bg', '6.7 : 1'],
  ['--ok', 'Meets', 'Status', '--bg', '10.7 : 1'],
  ['--no', 'Does not meet', 'Status', '--bg', '8.2 : 1'],
  ['--uni', 'University decides', 'Status', '--bg', '9.0 : 1'],
] as const

const RESULTS: [Status, string, string, string][] = [
  ['meets', 'You meet this requirement.', 'meets', '10.7 : 1'],
  ['does_not_meet', 'Below the minimum, by the margin shown.', 'does_not_meet', '8.2 : 1'],
  ['need_details', 'One missing fact. Add it and check again.', 'unknown (missing input)', '13.3 : 1'],
  ['university_decides', 'No published rule to compute.', 'unknown (judgement) / not_published', '9.0 : 1'],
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
  ['Rise', '700 ms', 'A new section or row arrives.', 'm-rise', box('120px', '28px', '--fg')],
  ['Pop', '500 ms', 'A result is decided (a status chip lands).', 'm-pop', box('36px', '36px', '--ok', '50%')],
  ['Bar to the line', '900 ms', 'Your value grows towards the university’s minimum.', 'm-grow-x', box('180px', '10px', '--no')],
  ['Highlighter sweep', '900 ms', 'This sentence came from an official page.', 'hl', null],
  ['Working', 'loops while busy', 'A real server step is running.', 'm-spin', {
    ...box('22px', '22px', '--bg', '50%'),
    border: 'var(--ring) solid var(--spin-track)',
    borderTopColor: 'var(--hl)',
  }],
  ['Pulse', '1.6 s, loops', 'The server is waking; stops when ready.', 'm-ring', box('28px', '28px', '--ring-fill', '50%')],
  ['Slide in', '450 ms', 'A source is read, a step completes.', 'm-slide', box('150px', '28px', '--blue')],
  ['Fade', '700 ms', 'A panel swaps for the next one.', 'm-fade', box('120px', '28px', '--muted')],
]

export default function DesignBoard() {
  const [values, setValues] = useState<Record<string, string>>({})
  const [round, setRound] = useState(0)
  const [paused, togglePause] = usePause()
  const { toast, show } = useToast()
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
        <Eyebrow>v3 · dark reading room</Eyebrow>
        <h1 id="screen-title" className="serif board-title">
          The system behind every screen.
        </h1>
        <p className="board-lead">
          One accent with one meaning: the highlight marks a sentence from an official page, and the main action.
          Everything else stays quiet so the evidence stands out.
        </p>
      </div>

      <section aria-labelledby="col" className="board-section">
        <h2 id="col" className="serif board-h2">
          Colour, with measured contrast
        </h2>
        <div className="board-grid board-grid-200">
          {SWATCHES.map(([token, name, use, ink, note]) => (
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
                  {note && ` · ${note}`}
                </span>
                <span className="board-note">{use}</span>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <Card as="section" aria-labelledby="typ" className="board-panel">
        <h2 id="typ" className="serif board-h2">
          Type
        </h2>
        <div className="board-grid board-grid-320">
          <div className="board-stack">
            <Eyebrow>Display · Instrument Serif</Eyebrow>
            <span className="serif type-display">Can you apply?</span>
            <span className="board-caption">Headlines and big numbers. Italic for the second voice.</span>
          </div>
          <div className="board-stack">
            <Eyebrow>Interface · Inter</Eyebrow>
            <span className="type-body">
              Add your degree, grades and test scores. One idea per sentence, about 20 words at most.
            </span>
            <span className="board-caption">Body 16–19 px, labels 13–15 px.</span>
          </div>
          <div className="board-stack">
            <Eyebrow>Evidence · JetBrains Mono</Eyebrow>
            <span className="mono type-mono">IELTS ≥ 7.0 · 31 May 2027 · 0.801</span>
            <span className="board-caption">Rules, dates, sources and scores.</span>
          </div>
        </div>
      </Card>

      <section aria-labelledby="st" className="board-section">
        <h2 id="st" className="serif board-h2">
          Four results: icon, word and colour together
        </h2>
        <Card>
          <table className="board-table">
            <thead>
              <tr>
                <th scope="col">Shown</th>
                <th scope="col">What it means for you</th>
                <th scope="col">Engine value</th>
                <th scope="col">Contrast</th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map(([status, meaning, engine, contrast]) => (
                <tr key={status}>
                  <td>
                    <StatusChip status={status} />
                  </td>
                  <td>{meaning}</td>
                  <td className="mono">{engine}</td>
                  <td className="mono">{contrast}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <p className="board-caption">
          “We need your details” is the only dashed outline, so it reads apart from the others even without colour.
        </p>
      </section>

      <Card as="section" aria-labelledby="btn" className="board-panel">
        <h2 id="btn" className="serif board-h2">
          Controls
        </h2>
        <div className="board-row">
          <Button onClick={demoToast}>Primary action</Button>
          <Button variant="ghost" onClick={demoToast}>
            Secondary
          </Button>
          <Button variant="ghost" small onClick={demoToast}>
            Small, 44 px tall
          </Button>
          <Pill>Pill label</Pill>
        </div>
        <p className="board-caption">
          Every target is at least 44 px. Keyboard focus is a 2 px outline with 3 px offset. Pressing sinks by 1 px.
        </p>
      </Card>

      <Card as="section" aria-labelledby="ev" className="board-panel">
        <h2 id="ev" className="serif board-h2">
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
          <h2 id="mo" className="serif board-h2">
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
          <li>Only transform and opacity move (plus the highlight’s width and a drawn stroke); one easing curve.</li>
          <li>UI changes take 160–240 ms; explainer beats 600–900 ms.</li>
          <li>Explanatory loops run while the page is open and have a Pause control. No replay buttons anywhere.</li>
          <li>With reduced motion turned on, every sequence shows its final frame and nothing loops.</li>
        </ul>
      </section>
      <Toast toast={toast} />
    </div>
  )
}
