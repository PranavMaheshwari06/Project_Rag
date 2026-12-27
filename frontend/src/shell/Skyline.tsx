// The eight cities, drawn flat: they stand on the footer of every page.
import { CITIES, outline } from '../stage/cities'

const STEP = 2.6
const HEIGHT = 2.06
const SHAPE = CITIES.map((c, i) => outline(c.blocks, (i + 0.5) * STEP)).join('')

export default function Skyline() {
  return (
    <svg className="skyline" viewBox={`0 ${-HEIGHT} ${CITIES.length * STEP} ${HEIGHT}`} aria-hidden="true">
      <path d={SHAPE} />
    </svg>
  )
}
