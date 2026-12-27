// The building of a city from the front, drawn flat from the same blocks as in 3D. Decorative: its name stands beside it.
import type { Block } from './cities'

export default function Sight({ blocks }: { blocks: readonly Block[] }) {
  const back = [...blocks].sort((a, b) => a[2] - b[2]) // nearer blocks last
  return (
    <svg className="sight" viewBox="-0.95 -2.1 1.9 2.14" aria-hidden="true">
      {back.map(([x, y, , w, h, , colour, turn], i) => {
        const wide = turn ? w * 1.2 : w
        return <rect key={i} x={x - wide / 2} y={-y - h / 2} width={wide} height={h} fill={colour} />
      })}
    </svg>
  )
}
