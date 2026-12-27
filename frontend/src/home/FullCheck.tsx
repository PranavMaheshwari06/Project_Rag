// The whole example check for TUM, one requirement at a time while the section is pinned, all in a list otherwise. Every
// result, margin and quoted sentence is the engine's (generated/home.json); the words around them are in content/home.ts.
import { useRef } from 'react'
import { FULL, REQUIREMENTS, RESULTS } from '../content/home'
import home from '../generated/home.json'
import { Icon } from '../ui/icons'
import { OutLink } from '../ui/parts'
import { Button } from '../ui/primitives'
import { fill } from './numbers'
import { count, kindOf, ORDER } from './results'
import { goAlong } from './track'

const RULES = home.requirements.map((r) => ({ ...r, ...REQUIREMENTS[r.id], kind: kindOf(r) }))
export const KINDS = RULES.map((r) => r.kind)
const STEPS = RULES.length + 1.4 // the last part belongs to the result

/** where the reader is, from how far the section has scrolled: twice the step, plus 1 when its plank is laid */
export const halfStep = (done: number) => Math.floor(done * STEPS) * 2 + +((done * STEPS) % 1 >= 0.4)
export const stepAt = (half: number) => ({ now: Math.min(RULES.length, half >> 1), laid: Math.min(RULES.length, (half + 1) >> 1) })

export default function FullCheck({ pinned, half }: { pinned: boolean; half: number }) {
  const { now, laid } = pinned ? stepAt(half) : { now: -1, laid: RULES.length }
  const track = useRef<HTMLDivElement>(null)
  /** the keyboard moves on to another requirement: the page follows it */
  const follow = (i: number) => (pinned && i !== now ? () => goAlong(track.current!, (i + 0.7) / STEPS, 'auto') : undefined)
  const on = (i: number) => (i === now ? 'is-on' : undefined)
  return (
    <div className="track" ref={track} data-track={pinned || undefined}>
      <div className="pin">
        <div className="wrap desk">
          <ol className="names" aria-label={FULL.names}>
            {RULES.map((r, i) => (
              <li key={r.id} className={`res ${r.kind} ${on(i) ?? ''}${i >= laid ? ' is-open' : ''}`}>
                <Icon name={r.kind} />
                <span>{r.name}<span className="sr-only">: {FULL.results[r.kind]}</span></span>
              </li>
            ))}
          </ol>
          <ol className="rules">
            {RULES.map((r, i) => (
              <li key={r.id} className={on(i)} onFocus={follow(i)}>
                <div className="what">
                  <p className="step">{FULL.step(i + 1, RULES.length)}</p>
                  <h3>{r.title}</h3>
                  <p>{r.text}</p>
                </div>
                <div className="facts">
                  <dl>
                    <div><dt>{r.asks[0]}</dt><dd>{fill(r.asks[1])}</dd></div>
                    <div><dt>{FULL.has}</dt><dd>{fill(r.has)}</dd></div>
                    <div><dt>{FULL.result}</dt><dd className={`res ${r.kind}`}><Icon name={r.kind} />{FULL.results[r.kind]}{r.over && r.margin && `, ${r.over(r.margin)}`}</dd></div>
                    <div className={r.kind === 'not_met' || r.kind === 'you' ? 'todo is-due' : 'todo'}><dt>{FULL.todo}</dt><dd>{r.todo}</dd></div>
                  </dl>
                  <p className="said">{FULL.said} <OutLink url={r.url}>{new URL(r.url).hostname.replace('www.', '')}</OutLink></p>
                  <blockquote>{r.quote}</blockquote>
                </div>
              </li>
            ))}
            <li className={on(RULES.length)} onFocus={follow(RULES.length)}>
              <div className="what">
                <h3>{FULL.sum.title}</h3>
                <p>{FULL.sum.text}</p>
                <p><Button to="/example">{FULL.sum.link}</Button></p>
              </div>
              <ul className="score">
                {ORDER.map((k) => <li key={k} className={`res ${k}`}><Icon name={k} /><b>{count(KINDS, k)}</b> {RESULTS[k]}</li>)}
              </ul>
            </li>
          </ol>
        </div>
        <div className="slot" data-slot aria-hidden="true" />
      </div>
    </div>
  )
}
