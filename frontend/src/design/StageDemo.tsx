// Every scene of the 3D stage, one below the other, with example values. Part of the dev-only /design board.
import { useRef, useState } from 'react'
import { CITIES } from '../stage/cities'
import type { SceneName, Scenes } from '../stage/layouts'
import Stage, { type StageState } from '../stage/Stage'
import { Button } from '../ui/primitives'

const KINDS = ['meets', 'meets', 'meets', 'meets', 'not_met', 'you', 'others', 'others'] as const
const ORDER = ['others', 'meets', 'meets', 'others', 'not_met', 'meets', 'meets', 'you'] as const
const NAMES: [SceneName, string][] = [
  ['hero', 'The way to one city'], ['ask', 'Ask: the blocks leave'], ['cities', 'The railway line'], ['cloud', 'The official pages'], ['sentence', 'The sentence'],
  ['single', 'The comparison'], ['long', 'All requirements'], ['digits', 'A measured number'], ['calm', 'Questions'], ['close', 'Your own bridge'], ['wake', 'Start-up'],
]

export default function StageDemo() {
  const page = useRef<HTMLDivElement>(null)
  const [n, setN] = useState(8)
  const [stage, setStage] = useState<StageState>('waiting')
  const city = n % CITIES.length
  const scenes: Partial<Scenes> = {
    hero: { city, kinds: KINDS, shown: n }, cities: { lit: city }, single: { dark: false }, long: { kinds: ORDER.map((k, i) => (i < n ? k : 'open')) },
    digits: { text: '43/43', dark: false }, wake: { at: Math.min(4, n), stop: false, city },
  }
  return (
    <section aria-labelledby="stage-demo" className="board-section">
      <h2 id="stage-demo">The stage</h2>
      <div className="board-row">
        <Button variant="ghost" small onClick={() => setN((n + 1) % 9)}>Next step: {n} of 8</Button>
        <span className="board-note">The 3D is {stage}.</span>
      </div>
      <div ref={page}>
        <Stage page={page} scenes={scenes} mark={Math.min(n, 7)} onStage={setStage} />
        {NAMES.map(([name, title]) => (
          <div key={name} data-scene={name}>
            <p className="board-caption">{title}</p>
            <div className="board-scene" data-slot />
          </div>
        ))}
      </div>
    </section>
  )
}
