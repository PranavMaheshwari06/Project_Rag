import { describe, expect, it } from 'vitest'
import { Color } from 'three'
import { CITIES } from './cities'
import { canWrite, FLOOR, layout, linear, PITCH, spans, student, type Plank, type Scene } from './layouts'
import { BLOCKS } from './world'

const LONGEST: Plank[] = ['meets', 'not_met', ...Array<Plank>(11).fill('you')] // 13 requirements, as in the Saarland programme
const EIGHT: Plank[] = ['others', 'meets', 'meets', 'others', 'not_met', 'meets', 'meets', 'you']
const cities = CITIES.map((_, city) => city)
const SCENES: Scene[] = [
  ...cities.map((city): Scene => ({ name: 'hero', state: { city, kinds: LONGEST as never, shown: 13 } })),
  { name: 'ask', state: {} },
  ...cities.map((lit): Scene => ({ name: 'cities', state: { lit } })),
  { name: 'cloud', state: {} },
  { name: 'sentence', state: {} },
  { name: 'single', state: {} },
  { name: 'long', state: { kinds: EIGHT } },
  { name: 'digits', state: { text: '888/888' } },
  { name: 'calm', state: {} },
  { name: 'close', state: {} },
  ...[0, 1, 2, 3, 4].flatMap((at) => [false, true].map((stop): Scene => ({ name: 'wake', state: { at, stop, city: 0 } }))),
]
const blocks = (scene: Scene, big: boolean) => {
  const out: number[][] = []
  layout(scene, big)[1]((i, x, y, z, w, h, d) => {
    expect(out[i], `block ${i} is set once`).toBeUndefined()
    out[i] = [x, y, z, w, h, d]
  }, () => {})
  return out
}

describe.each([['wide', true, BLOCKS.big], ['narrow', false, BLOCKS.small]] as const)('on a %s screen', (_, big, room) => {
  it('every scene fits into the blocks there are, with real numbers only', () => {
    for (const scene of SCENES) {
      const list = blocks(scene, big), name = `${scene.name} ${JSON.stringify(scene.state)}`
      expect(list.length, name).toBeLessThanOrEqual(room)
      expect(Object.keys(list).length, name).toBe(list.length) // no block left out
      expect(list.flat().every(Number.isFinite), name).toBe(true)
      expect(list.every(([, , , w, h, d]) => w >= 0 && h >= 0 && d >= 0), name).toBe(true)
    }
  })

  it('the way to a city has one plank for each requirement, side by side, and the gap is wider', () => {
    const at = spans(LONGEST, big)
    expect(at).toHaveLength(13)
    at.slice(1).forEach((p, i) => expect(p.x - p.pitch / 2).toBeCloseTo(at[i].x + at[i].pitch / 2))
    expect(at[1].pitch).toBeCloseTo(at[0].pitch * 1.7)
  })

  it('the student goes as far as the last met plank and never onto the gap', () => {
    const kinds = ['meets', 'meets', 'not_met', 'you', 'others'] as const
    const stands = (shown: number) => student({ name: 'hero', state: { city: 0, kinds, shown } }, big)!
    const at = spans(kinds, big)
    expect(stands(0).x).toBeLessThan(at[0].x)
    expect(Math.round((stands(1).x - at[0].x) * 100)).toBe(6)
    for (const shown of [2, 3, 4, 5]) expect(stands(shown).x).toBeCloseTo(at[1].x + 0.06)
    expect([2, 3, 5].map((n) => stands(n).pose)).toEqual(['stand', 'look', 'look'])
  })
})

it('a requirement that is not met leaves a hole; the others leave blocks at the height of the bridge', () => {
  const laid = (kind: Plank) => blocks({ name: 'long', state: { kinds: [kind] } }, true).filter(([x, y, , w]) => w > 0 && Math.abs(x) < PITCH / 2 && y > -0.1 && y < 1)
  expect(laid('not_met')).toHaveLength(0)
  expect(laid('open')).toHaveLength(0)
  expect(laid('others')).toHaveLength(14) // only the frame of 4 x 5
  expect(laid('meets')).toHaveLength(20)
  expect(Math.min(...laid('you').map(([, y]) => y))).toBeGreaterThan(Math.max(...laid('meets').map(([, y]) => y)) + 0.3)
})

it('the two towers differ by one step: half an IELTS point', () => {
  const steps = blocks({ name: 'single', state: {} }, true).filter(([, , , , h]) => Math.abs(h - 0.186) < 1e-6)
  const top = (side: number) => Math.round((Math.max(...steps.filter(([x]) => x * side > 0).map(([, y]) => y)) - FLOOR) / 0.2 + 0.5)
  expect([top(-1), top(1)]).toEqual([13, 14])
})

it('numbers are light on a dark ground and dark on a light one', () => {
  const light = (scene: Scene, dark: boolean) => {
    const seen: number[] = []
    layout(scene, true, dark)[1]((_i, _x, _y, _z, _w, _h, _d, [r, g, b] = [1, 1, 1]) => void seen.push(r + g + b), () => {})
    return seen
  }
  expect(Math.max(...light({ name: 'digits', state: { text: '43' } }, false))).toBeLessThan(0.6)
  expect(Math.min(...light({ name: 'digits', state: { text: '43' } }, true))).toBeGreaterThan(2)
  expect(light({ name: 'single', state: {} }, true)).not.toEqual(light({ name: 'single', state: {} }, false))
})

it('writes every measured number and calculates colours as three.js does', () => {
  expect(['43/43', '234/234', '90%', '13/14', '6.5'].every(canWrite)).toBe(true)
  expect(canWrite('n/a')).toBe(false)
  for (const hex of ['#e2b968', '#0a0a0a', '#ffffff']) linear(hex).forEach((v, i) => expect(v).toBeCloseTo(new Color(hex).toArray()[i], 5))
})
