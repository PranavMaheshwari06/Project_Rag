// The way of the example student to one of three cities: one plank for each requirement. The planks are laid one by one up
// to the first requirement that is not met; the numbers beside them count along.
import { useEffect, useRef, useState } from 'react'
import { RESULTS, TRIP } from '../content/home'
import { useReducedMotion } from '../design/motion'
import programmes from '../generated/demo/programmes.json'
import home from '../generated/home.json'
import { CITIES } from '../stage/cities'
import Sight from '../stage/Sight'
import type { StageState } from '../stage/Stage'
import { Icon } from '../ui/icons'
import { OutLink } from '../ui/parts'
import { day, fill } from './numbers'
import { count, kindOf, ORDER } from './results'

const PLANK_MS = 500
const PAUSE_MS = 900 // at the gap
const PATIENCE_MS = 5000 // the 3D does not come: the numbers count without it

export const TRIPS = home.trips.map((t) => ({
  ...t,
  ...programmes[t.slug as keyof typeof programmes],
  rule: t.url,
  build: CITIES.findIndex((c) => c.city === t.city),
  kinds: t.rules.map(kindOf).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)),
}))
/** two cities by chance, then always Munich: the rest of the page follows TUM */
const choose = () => [...TRIPS.slice(0, -1).sort(() => Math.random() - 0.5).slice(0, 2), TRIPS[TRIPS.length - 1]]

export function useTrip(stage: StageState) {
  const still = useReducedMotion()
  const place = useRef<HTMLDivElement>(null)
  const [trips] = useState(choose)
  const [at, setAt] = useState(0)
  const [seen, setSeen] = useState(false)
  const [laid, setLaid] = useState(0)
  const [chosen, setChosen] = useState(false)
  const trip = trips[at], all = trip.kinds.length, gap = trip.kinds.lastIndexOf('not_met') + 1
  const shown = still || stage === 'off' ? all : laid

  // the student sets off once the way is on the screen: on a phone that is after a short scroll
  useEffect(() => {
    if (seen || stage === 'off') return
    if (stage === 'waiting') {
      const id = setTimeout(() => setSeen(true), PATIENCE_MS)
      return () => clearTimeout(id)
    }
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { threshold: 0.4 })
    watch.observe(place.current!)
    return () => watch.disconnect()
  }, [stage, seen])
  useEffect(() => {
    if (!seen || shown === all) return
    const next = setTimeout(() => setLaid(shown < gap ? shown + 1 : all), shown < gap ? PLANK_MS : PAUSE_MS)
    return () => clearTimeout(next)
  }, [seen, shown, gap, all, at])

  const go = (i: number) => {
    setAt(i)
    setLaid(0)
    setSeen(true)
    setChosen(true)
  }
  return { trips, at, trip, shown, counts: seen || shown === all, go, place, chosen, scene: { city: trip.build, kinds: trip.kinds, shown } }
}

export default function Journey({ trips, at, trip, shown, counts, go, place, chosen, flat }: ReturnType<typeof useTrip> & { flat: boolean }) {
  const { city, university, programme, kinds, missing, rule, early_deadline: early } = trip
  const done = shown === kinds.length, first = TRIP.steps[missing]
  return (
    <div className="trip">
      <p className="who" id="who"><b>{TRIP.who[0]}</b> {fill(TRIP.who[1])}</p>
      <div className="towns" role="group" aria-labelledby="who">
        {trips.map((t, i) => (
          <button key={t.city} type="button" aria-pressed={i === at} onClick={() => go(i)}>
            <Sight blocks={CITIES[t.build].blocks} />
            {t.city}
          </button>
        ))}
      </div>
      <div className="slot" data-slot ref={place} aria-hidden="true">
        {/* without 3D the same way is drawn flat: one bar for each requirement */}
        {flat && <p className="strip">{kinds.map((k, i) => <i key={i} className={k} />)}<Sight blocks={CITIES[trip.build].blocks} /></p>}
      </div>
      <div className={`found${done ? '' : ' is-busy'}`}>
        <div>
          <h2>{university}</h2>
          <p>{programme}</p>
          <p className="about"><b>{kinds.length}</b> {TRIP.about}</p>
        </div>
        <ul>
          {ORDER.map((k) => (
            <li key={k} className={`res ${k}`}>
              <Icon name={k} />
              <span className="sr-only">{count(kinds, k)}</span>
              <b aria-hidden="true">{counts ? count(kinds.slice(0, shown), k) : '–'}</b> {RESULTS[k]}
            </li>
          ))}
        </ul>
        <div className="do">
          <p>{TRIP.first}</p>
          <h3>{first}</h3>
          {early && <p>{TRIP.late(day(early.missed), day(early.open))}</p>}
          <p><OutLink url={rule}>{TRIP.link}</OutLink></p>
        </div>
      </div>
      <p className="sr-only" role="status">
        {chosen && done && `${city}, ${university}: ${ORDER.map((k) => `${count(kinds, k)} ${RESULTS[k]}`).join(', ')}. ${TRIP.first}: ${first}`}
      </p>
    </div>
  )
}
