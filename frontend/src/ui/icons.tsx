// The four results as a small icon and as a plank, drawn as in the design mock. Decorative: a word always stands beside them.
import type { CSSProperties } from 'react'

export type Kind = 'meets' | 'not_met' | 'you' | 'others'

const ICONS: Record<Kind | 'down' | 'left' | 'right', string> = {
  meets: 'm4 13 5 5L20 6',
  not_met: 'M6 6l12 12M18 6 6 18',
  you: 'M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3',
  others: 'M3 9l9-5 9 5zM5 20h14M6 10v7M12 10v7M18 10v7',
  down: 'm6 9 6 6 6-6',
  left: 'M8 5 4 9l4 4M4 9h9a6 6 0 0 1 0 12h-2',
  right: 'm16 5 4 4-4 4M20 9h-9a6 6 0 0 0 0 12h2',
}

export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
)

// [path, fill token, line token, line width]
type Shape = [d: string, fill: string | null, line?: string, width?: number]
const PLANKS: Record<Kind, Shape[]> = {
  meets: [
    ['M14 8h44L46 28H2z', 'wood'],
    ['M11 13h44M8 18h44M5 23h44', null, 'wood-line', 1.6],
    ['M2 28h44v7H2z', 'wood-front'],
    ['M46 28 58 8v7L46 35z', 'wood-side'],
  ],
  you: [
    ['M14 8h44L46 28H2z', 'blue'],
    ['M16 11h36L43 25H8z', 'blue-line'],
    ['M2 28h44v7H2z', 'blue-front'],
    ['M46 28 58 8v7L46 35z', 'blue-side'],
  ],
  // hangs from its rope
  not_met: [
    ['M2 6h56', null, 'rope', 2.4],
    ['M13 7h37l-5 30H8z', 'red'],
    ['M20 8 15 36M29 8l-4 28M39 8l-4 28', null, 'red-line', 1.6],
    ['m50 7 5 3-5 29-5-2z', 'red-side'],
  ],
  // an empty frame
  others: [
    ['M14 8h44L46 28H2zM18.5 12.5 11 23.5h32.5l7-11z', 'frame', 'frame-line', 1.4],
    ['M2 28h44v5H2z', 'frame-front', 'frame-line', 1.4],
    ['M46 28 58 8v5L46 33z', 'frame-side', 'frame-line', 1.4],
  ],
}

export const Plank = ({ kind }: { kind: Kind }) => (
  <svg className="plank" viewBox="0 0 60 40" aria-hidden="true">
    {PLANKS[kind].map(([d, fill, line, width]) => (
      <path key={d} d={d} fillRule="evenodd" strokeWidth={width} strokeLinejoin="round"
        style={{ fill: fill ? `var(--${fill})` : 'none', stroke: line && `var(--${line})` } as CSSProperties} />
    ))}
  </svg>
)
