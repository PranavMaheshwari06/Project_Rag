// The eight cities on the railway line. While the section is pinned the train runs with the scroll; a city can always be chosen.
import { useEffect, useRef } from 'react'
import { LINE } from '../content/home'
import { useReducedMotion } from '../design/motion'
import programmes from '../generated/demo/programmes.json'
import { CITIES } from '../stage/cities'
import Sight from '../stage/Sight'
import { OutLink } from '../ui/parts'
import { Button } from '../ui/primitives'
import { fill } from './numbers'
import { goAlong } from './track'

const all = Object.entries(programmes).map(([slug, p]) => ({ slug, ...p }))
export const STOPS = CITIES.map((c) => ({ ...c, programmes: all.filter((p) => p.university === c.uni) }))

export default function Cities({ at, onChoose, pinned }: { at: number; onChoose: (city: number) => void; pinned: boolean }) {
  const track = useRef<HTMLDivElement>(null), list = useRef<HTMLOListElement>(null)
  const still = useReducedMotion()
  const { uni, city, sight, programmes: here } = STOPS[at]
  useEffect(() => { // on a phone the row of cities is wider than the screen
    const row = list.current!, stop = row.children[at] as HTMLElement
    if (row.scrollWidth > row.clientWidth) row.scrollTo({ left: stop.offsetLeft - (row.clientWidth - stop.offsetWidth) / 2, behavior: still ? 'auto' : 'smooth' })
  }, [at, still])
  const choose = (i: number) => {
    if (!pinned) return onChoose(i)
    goAlong(track.current!, (i + 0.5) / STOPS.length, 'smooth')
  }
  return (
    <div className="track" ref={track} data-track={pinned || undefined}>
      <div className="pin">
        <div className="wrap head">
          <h2 id="home-cities">{LINE.title}</h2>
          <p className="lead">{fill(pinned ? LINE.text : LINE.still)}</p>
        </div>
        <div className="slot" data-slot aria-hidden="true" />
        <div className="line">
          <ol className="stops" ref={list}>
            {STOPS.map((s, i) => (
              <li key={s.city}>
                <button type="button" aria-pressed={i === at} onClick={() => choose(i)}>
                  <Sight blocks={s.blocks} />
                  <b>{s.city}</b>
                  <span>{s.uni}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="stop" aria-live={pinned ? 'off' : 'polite'}>
            <h3>{uni}</h3>
            <p>{LINE.sight(sight, city)}</p>
            <ul>{here.map((p) => <li key={p.slug}><OutLink url={p.url}>{p.programme}</OutLink></li>)}</ul>
            <Button variant="link" to={`/check?${new URLSearchParams(here.map((p) => ['programme', p.slug]))}`}>{LINE.check(here.length)}</Button>
          </div>
        </div>
      </div>
    </div>
  )
}
