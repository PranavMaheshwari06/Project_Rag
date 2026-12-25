import { describe, expect, it } from 'vitest'
import { BANK_X, GAP, GATE_X, START_X, WALK, X0 } from './config'
import { arrive, begin, steer, stopX, target, type Lane, type Plan, type Walk } from './route'

const lane = (i: number, of: number, met: number, n: number): Lane => ({ met, n, w: 10 / Math.max(n, 1), z: (i - (of - 1) / 2) * GAP })

/** every point passed, with the state that led there */
function walk(lanes: Lane[], plan: Plan, s: Walk, steps = 999) {
  const path = [{ ...target(s, lanes), s }]
  for (let i = 0; i < steps; i++) {
    const next = arrive(s, lanes, plan)
    if (next === s) break
    s = next
    path.push({ ...target(s, lanes), s })
  }
  return path
}

const COUNTS = [1, 2, 3, 4, 5]
const LAID = [0, 1, 2, 3, 4, 5, 6]

describe('the tour', () => {
  it.each(COUNTS.flatMap((of) => LAID.map((met) => [of, met])))('%i bridges, the first with %i of 6 planks laid', (of, met) => {
    const lanes = Array.from({ length: of }, (_, i) => lane(i, of, (met + i) % 7, 6))
    const path = walk(lanes, { tour: true, sel: 0 }, begin(0))
    // every bridge in turn, twice, then rest
    expect(path.filter((p) => p.s.phase === 'stand').map((p) => p.s.lane)).toEqual(Array.from({ length: of * WALK.rounds }, (_, i) => i % of))
    path.slice(1).forEach((b, i) => {
      const a = path[i]
      // only along the bank road or along one bridge
      expect(a.x === b.x ? a.x === BANK_X || a.z === b.z : a.z === b.z).toBe(true)
      // never past the last laid plank, and to the gate only when every plank is laid
      const l = lanes[b.s.lane]
      if (b.x > START_X) expect(l.met > 0 && (l.met === l.n ? b.x === GATE_X : b.x < X0 + l.met * l.w)).toBe(true)
    })
  })
})

describe('choosing a bridge', () => {
  const lanes = [0, 1, 2, 3, 4].map((i) => lane(i, 5, i, 6))
  const PHASES = ['along', 'out', 'stand', 'back'] as const
  it.each(PHASES.flatMap((phase) => lanes.flatMap((_, from) => lanes.map((_, sel) => [phase, from, sel] as const))))(
    'while %s on bridge %i, bridge %i is chosen: leaves over the bank, ends there and stays',
    (phase, from, sel) => {
      const plan = { tour: false, sel }
      const path = walk(lanes, plan, steer({ phase, lane: from, visits: 0 }, plan), 50)
      const end = path[path.length - 1]
      expect(end).toMatchObject({ x: stopX(lanes[sel]), s: { phase: 'stand', lane: sel } })
      path.slice(1).forEach((p, i) => expect(p.z === path[i].z || (path[i].x === BANK_X && p.x === BANK_X)).toBe(true))
    },
  )
})

describe('nothing to walk on', () => {
  it('no bridge: waits on the bank', () => {
    expect(target(begin(0), [])).toEqual({ x: BANK_X, z: 0 })
  })

  it('a bridge without planks: stops in front of it, never at the gate', () => {
    const empty = lane(0, 1, 0, 0)
    expect(stopX(empty)).toBe(START_X)
    const path = walk([empty, lane(1, 2, 0, 0)], { tour: true, sel: 0 }, begin(0))
    expect(path.filter((p) => p.s.phase === 'stand')).toHaveLength(2 * WALK.rounds)
    expect(Math.max(...path.map((p) => p.x))).toBe(START_X)
  })
})
