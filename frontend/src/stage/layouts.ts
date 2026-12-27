// What the stage builds for each section of a page: a list of blocks, and where the camera stands. No three.js here, so
// every scene can be tested without a graphics card. Moving from one section to the next moves the same blocks.
import type { Kind } from '../ui/icons'
import { CITIES, type Block } from './cities'
import { STAGE } from './config'

const { sin, cos, PI, max, floor } = Math
export type Colour = readonly [number, number, number]
type Turn = readonly [number, number, number, number]
/** adds one block: its number, centre, size, colour and turn */
export type Put = (i: number, x: number, y: number, z: number, w: number, h: number, d: number, colour?: Colour, turn?: Turn) => void

/** a requirement on the bridge; 'open' = not looked at yet */
export type Plank = Kind | 'open'
export interface Scenes {
  hero: { city: number; kinds: readonly Kind[]; shown: number }
  ask: object
  cities: { lit: number }
  cloud: object
  sentence: object
  single: object
  long: { kinds: readonly Plank[] }
  digits: { text: string }
  calm: object
  close: object
  /** at: the real start-up step that runs now, 4 = ready */
  wake: { at: number; stop: boolean; city: number }
}
export type SceneName = keyof Scenes

export interface View {
  /** the camera turns from the first to the second value while the section scrolls by */
  yaw: readonly [number, number]
  elev: number
  cy: number
  /** the part of the scene that must fit into its place on the page */
  w: number
  h: number
  floor?: number
  fx?: number
  /** the camera travels along the scene while the section scrolls by */
  travel?: readonly [number, number]
}

/** a steady value from 0 to 1 for block i: every visit looks the same */
export const hash = (i: number) => {
  const x = sin(i * 127.1 + 11.7) * 43758.5453
  return x - floor(x)
}
/** the value a renderer calculates with, from a colour as designers write it */
export const linear = (hex: string): Colour =>
  [1, 3, 5].map((at) => {
    const v = parseInt(hex.slice(at, at + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as unknown as Colour
const mixed = (a: Colour, b: Colour, t: number) => a.map((v, i) => v + (b[i] - v) * t) as unknown as Colour

export const W = linear(STAGE.white)
const G = linear(STAGE.grey), D = linear(STAGE.mid), K = linear(STAGE.rail), A = linear(STAGE.gold)
const NAVY = linear(STAGE.navy), BLUE = linear(STAGE.blue), GREEN = linear(STAGE.green), SACK = linear(STAGE.rucksack)
const EDGE = { meets: linear(STAGE.meets), not_met: linear(STAGE.not_met), you: linear(STAGE.you) }
export const LEVEL: Turn = [0, 0, 0, 1]
const turnY = (a: number): Turn => [0, sin(a / 2), 0, cos(a / 2)]
const turnZ = (a: number): Turn => [0, 0, sin(a / 2), cos(a / 2)]

export const PITCH = 1.6
export const FLOOR = -1.75

/** One requirement is one plank. Met: laid. Not met: a gap, with a red edge on the beam. You can answer: lifted, waiting.
 * The university decides: only a frame. Open: not there yet. */
function plank(put: Put, i: number, x: number, kind: Plank, pitch = PITCH) {
  const n = pitch < 1 ? 3 : 4, u = (pitch * 0.9) / n, w = u * 0.945 // a narrow plank has three blocks across, a wide one four
  for (let a = 0; a < n; a++)
    for (let b = 0; b < 5; b++, i++) {
      const side = a - (n - 1) / 2, px = x + side * u, pz = (b - 2) * 0.42, front = b === 4
      if (kind === 'meets') put(i, px, 0, pz, w, 0.2, 0.4, front ? EDGE.meets : mixed(W, G, hash(i) * 0.25))
      else if (kind === 'you') put(i, px, 0.62 + side * u * 0.277, pz, w, 0.2, 0.4, front ? EDGE.you : mixed(W, G, hash(i) * 0.25), turnZ(0.27))
      else if (kind === 'others') {
        const rim = a === 0 || a === n - 1 || b === 0 || front
        put(i, px, -0.02, pz, rim ? w : 0, rim ? 0.1 : 0, rim ? 0.4 : 0, rim ? D : G)
      } else if (kind === 'not_met') put(i, px + (hash(i) - 0.5), FLOOR - 1.6, pz, 0, 0, 0, G, turnZ(hash(i) * 3))
      else put(i, px, 2.6 + hash(i), pz, 0, 0, 0, W, turnZ(hash(i) - 0.5))
    }
  return i
}

function bank(put: Put, i: number, x0: number, dir: number, cols: number) {
  for (let a = 0; a < cols; a++)
    for (let b = 0; b < 5; b++)
      for (let l = 0; l < 3; l++, i++) {
        const there = l === 2 && (b === 0 || b === 4) && hash(a * 7 + b + dir) < 0.45 ? 0 : 1
        put(i, x0 + dir * (a + 0.5) * 0.62, FLOOR + (l + 0.5) * 0.61, (b - 2) * 0.62, 0.6 * there, 0.59 * there, 0.6 * there, mixed(W, G, 0.25 + hash(a * 31 + b * 5 + l) * 0.45))
      }
  return i
}

function pier(put: Put, i: number, x: number) {
  for (const s of [-1, 1]) for (let l = 0; l < 3; l++) put(i++, x, FLOOR + (l + 0.5) * 0.47, s * 0.84, 0.3, 0.45, 0.3, mixed(W, G, 0.35 + 0.2 * l))
  put(i++, x, FLOOR + 0.05, 0, 0.62, 0.1, 2.3, G)
  return i
}

/** the two beams run on under a gap, so a gap can be seen */
function beams(put: Put, i: number, x: number, pitch: number, gap: boolean) {
  for (const s of [-1, 1]) put(i++, x, -0.23, s * 0.84, pitch * 0.99, 0.17, 0.17, s > 0 && gap ? EDGE.not_met : D)
  return i
}

function bridge(put: Put, kinds: readonly Plank[], { cols, gate }: { cols: number; gate: boolean }) {
  const n = kinds.length, end = (n * PITCH) / 2, at = (k: number) => -end + (k + 0.5) * PITCH
  let i = bank(put, 0, -end - 0.06, -1, cols)
  i = bank(put, i, end + 0.06, 1, cols)
  kinds.forEach((kind, k) => { i = plank(put, i, at(k), kind) })
  kinds.forEach((kind, k) => { i = beams(put, i, at(k), PITCH, kind === 'not_met') })
  for (let k = 1; k < n; k++) if (n % 2 || k % 2) i = pier(put, i, -end + k * PITCH)
  if (gate) {
    const x = end + 0.72
    for (const s of [-1, 1]) for (let l = 0; l < 4; l++) put(i++, x, 0.29 + l * 0.42, s * 0.98, 0.42, 0.41, 0.42, W)
    for (let b = 0; b < 6; b++) put(i++, x, 1.92, (b - 2.5) * 0.41, 0.46, 0.3, 0.4, NAVY)
    for (let b = 0; b < 5; b++) put(i++, x, 0.92, (b - 2) * 0.3, 0.07, 1.6, 0.07, A)
  }
  return i
}

interface Page { rows: number; k: number; tilt?: number; hit?: number; rich?: boolean; head: Colour }
/** a sheet of paper: a few white blocks with thin blocks as lines of text. head: its title bar. hit: the line that counts, in gold */
function sheet(put: Put, i: number, cx: number, cy: number, cz: number, turn: number, size: number, { rows, k, tilt = 0, hit = -1, rich = false, head }: Page) {
  const [, sy, , cw] = turnY(turn), [, , sz, cz2] = turnZ(tilt), q: Turn = [sy * sz, sy * cz2, cw * sz, cw * cz2]
  const add = (a: number, b: number, out: number, w: number, h: number, d: number, c: Colour) => {
    const u = (a * cos(tilt) - b * sin(tilt)) * size, v = (a * sin(tilt) + b * cos(tilt)) * size
    put(i++, cx + u * cos(turn) + out * sin(turn), cy + v, cz - u * sin(turn) + out * cos(turn), w * size, h * size, d, c, q)
  }
  const cols = rich ? 3 : 2, tall = rich ? 4 : 2, parts = rich ? 5 : 2
  for (let j = 0; j < cols * tall; j++) add(((j % cols) - (cols - 1) / 2) * (0.74 / cols), (floor(j / cols) - (tall - 1) / 2) / tall, 0, 0.738 / cols, 0.997 / tall, 0.03 * size, W)
  for (let r = 0; r < rows; r++) {
    const on = r === hit, long = on || r === 0 ? 0.62 : 0.6 - 0.2 * hash(k * 9 + r) * (r % 3 === 2 ? 1.6 : 0.5), w = long / parts
    for (let c = 0; c < parts; c++)
      add(-0.31 + (c + 0.5) * w, 0.4 - (r + (r ? 0.4 : 0)) * (0.8 / rows), (on ? 0.055 : 0.02) * size, w * (rich ? 0.97 : 1),
        (on ? 0.62 : r ? 0.34 : 0.95) * (0.8 / rows), (on ? 0.09 : 0.025) * size, on ? A : r ? G : head)
  }
  return i
}

/** letters of 5 x 7 blocks */
const GLYPH: Record<string, string> = {
  0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100010001000100011111',
  3: '11110000010000101110000010000111110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110',
  6: '01110100001000011110100011000101110', 7: '11111000010001000100010000100001000', 8: '01110100011000101110100011000101110',
  9: '01110100011000101111000010000101110', '/': '00001000100001000100001000100010000', '%': '11000110010001000100010001001100011',
  '.': '00000000000000000000000000000000100',
}
export const canWrite = (text: string) => [...text].every((letter) => letter in GLYPH)
const dots = (letter: string) => [...(GLYPH[letter] ?? '')].flatMap((on, j) => (on === '1' ? [{ col: j % 5, row: floor(j / 5) }] : []))

const inked = new Map<string, Colour>()
const ink = (hex: string) => {
  if (!inked.has(hex)) inked.set(hex, linear(hex))
  return inked.get(hex)!
}
/** a building of cities.ts with its foot at y; not lit = plain blocks */
function building(put: Put, i: number, blocks: readonly Block[], x: number, y: number, z: number, k: number, lit: boolean) {
  for (const [bx, by, bz, w, h, d, c, turn] of blocks) {
    put(i, x + bx * k, y + by * k, z + bz * k, w * k, h * k, d * k, lit ? ink(c) : mixed(W, G, 0.2 + 0.55 * hash(i)), turn ? turnY(turn) : LEVEL)
    i++
  }
  return i
}

const CITY = 2.08
export const RAIL = -1.1
export const cityX = (k: number) => (k - (CITIES.length - 1) / 2) * CITY

const span = (big: boolean) => (big ? 7.4 : 5.6)
/** where each plank lies on the way to a city; a gap is wider, so that it is seen */
export function spans(kinds: readonly Plank[], big: boolean) {
  const wide = kinds.map((k) => (k === 'not_met' ? 1.7 : 1)), unit = span(big) / wide.reduce((a, b) => a + b, 0)
  let x = -span(big) / 2
  return wide.map((v) => {
    const pitch = v * unit
    x += pitch
    return { x: x - pitch / 2, pitch }
  })
}

type Fill = (put: Put, float: (i: number, phase: number) => void) => void
type Layout<S> = (state: S, big: boolean, dark: boolean) => [View, Fill]
const LAYOUTS: { [N in SceneName]: Layout<Scenes[N]> } = {
  // the way to one city: every requirement of its programme is one plank, the met ones first, then the gap
  hero: ({ city, kinds, shown }, big) => [{ yaw: [0.34, 0.22], elev: 0.3, cy: 0.72, w: big ? 13 : 11, h: big ? 5.9 : 5.6, fx: 0.95 }, (put) => {
    const at = spans(kinds, big), end = span(big) / 2 + 0.06
    let i = bank(put, 0, -end, -1, big ? 3 : 2)
    i = bank(put, i, end, 1, 6)
    at.forEach(({ x, pitch }, k) => { i = plank(put, i, x, k < shown ? kinds[k] : 'open', pitch) })
    at.forEach(({ x, pitch }, k) => { i = beams(put, i, x, pitch, k < shown && kinds[k] === 'not_met') })
    for (const x of [-span(big) / 4, 0, span(big) / 4]) i = pier(put, i, x)
    building(put, i, CITIES[city].blocks, end + 1.86, FLOOR + 1.83, -0.1, 1.72, true)
  }],

  // Ask is all text: the blocks leave
  ask: () => [{ yaw: [0.2, 0.1], elev: 0.2, cy: 0, w: 9, h: 4 }, () => {}],

  // one building per city on one railway line; the city the train stands at is in colour
  cities: ({ lit }, big) => [{ yaw: [0, 0], elev: 0.2, cy: -0.02, w: big ? CITIES.length * CITY + 0.9 : 5, h: big ? 2.75 : 3, floor: RAIL - 0.12, fx: big ? 0 : cityX(lit) }, (put) => {
    let i = 0
    CITIES.forEach((c, k) => { i = building(put, i, c.blocks, cityX(k), RAIL, 0, k === lit ? 1.16 : 0.98, k === lit) })
    for (let k = 0; k < CITIES.length * 5; k++) put(i++, (k + 0.5) * (CITY / 5) - (CITIES.length * CITY) / 2, RAIL - 0.05, 1.05, 0.12, 0.06, 0.62, D)
    for (const z of [0.86, 1.24]) for (let k = 0; k < CITIES.length; k++) put(i++, cityX(k), RAIL, z, CITY, 0.05, 0.06, K)
  }],

  // three pages in front, the rest of the web behind them
  cloud: () => [{ yaw: [-0.45, 0.25], elev: 0.14, cy: 0, w: 6.5, h: 4.4, floor: -2.2 }, (put) => {
    let i = 0
    const front = [[-1.4, 0.4, 0.7, 0.35, 0.12], [0.15, -0.25, 1.7, 0.05, -0.05], [1.7, 0.35, 0.6, -0.4, -0.15]]
    front.forEach(([x, y, z, turn, tilt], k) => { i = sheet(put, i, x, y, z, turn, 2.4, { rows: 9, k, tilt, rich: true, head: [BLUE, A, GREEN][k] }) })
    for (let k = 0; k < 34; k++) {
      const a = k * 2.4 + hash(k), far = 1.2 + 1.7 * hash(k + 40)
      i = sheet(put, i, sin(a) * far * 1.05, (hash(k + 11) - 0.5) * 3.9, cos(a) * far - 1.7, (hash(k + 5) - 0.5) * 1.5, 0.6 + 0.3 * hash(k + 7),
        { rows: 5, k, tilt: (hash(k + 21) - 0.5) * 0.9, head: [NAVY, BLUE, mixed(BLUE, W, 0.5)][k % 3] })
    }
  }],
  sentence: () => [{ yaw: [-0.5, -0.08], elev: 0.1, cy: 0, w: 6.4, h: 4.4, floor: -1.95 }, (put) => {
    let i = sheet(put, 0, 0.1, 0, 0.7, 0, 3.6, { rows: 11, k: 1, hit: 5, rich: true, head: NAVY })
    i = sheet(put, i, -1.8, 0.1, -0.7, -0.5, 2.5, { rows: 9, k: 0, tilt: 0.07, rich: true, head: BLUE })
    i = sheet(put, i, 2, -0.1, -0.9, 0.45, 2.5, { rows: 9, k: 2, tilt: -0.08, rich: true, head: GREEN })
    for (let k = 0; k < 14; k++)
      i = sheet(put, i, ((k % 7) - 3) * 0.95, (k < 7 ? 1 : -0.8) + 0.4 * hash(k), -3.4 - hash(k + 2), 0, 0.95, { rows: 5, k, tilt: (hash(k + 4) - 0.5) * 0.8, head: [NAVY, BLUE][k % 2] })
  }],
  // two towers, one step for every half point of IELTS: 6.5 is 13 steps, 7.0 is 14. The step above the line is the difference
  single: (_, _big, dark) => [{ yaw: [0.34, 0.16], elev: 0.17, cy: 0.22, w: 8.4, h: 4.9 }, (put) => {
    const H = STEP, line = dark ? W : NAVY
    let i = 0
    for (const [x, steps] of [[-1.05, 13], [1.05, 14]])
      for (let l = 0; l < steps; l++) for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) {
        put(i, x + (a - 1) * 0.42, FLOOR + (l + 0.5) * H, (b - 0.5) * 0.5, 0.41, H * 0.93, 0.49, l === 13 ? A : mixed(x < 0 ? BLUE : GREEN, W, 0.04 + 0.16 * hash(i)))
        i++
      }
    for (let k = 0; k < 10; k++) put(i++, (k - 4.5) * 0.36, FLOOR + 13 * H, 0.56, 0.36, 0.05, 0.05, line)
    for (const { text, x, y } of [{ text: '6.5', x: -3.05, y: 13.6 }, { text: '7.0', x: 3.05, y: 14.6 }])
      [...text].forEach((letter, k) => {
        for (const { col, row } of dots(letter)) put(i++, x + (k - 1) * 0.5 + (col - 2) * 0.09, FLOOR + y * H + 0.1 - row * 0.09, 0.3, 0.086, 0.086, 0.12, line)
      })
  }],

  // all requirements of one programme, and the Munich building on the far bank
  long: ({ kinds }, big) => [{ yaw: [0.3, 0.14], elev: 0.3, cy: 0.8, w: big ? 19.6 : 6.4, h: big ? 6 : 5.4, fx: 0.7, travel: big ? undefined : [-6, 8] }, (put) => {
    const i = bridge(put, kinds, { cols: 7, gate: false })
    building(put, i, CITIES[CITIES.length - 1].blocks, (kinds.length / 2) * PITCH + 2.1, FLOOR + 1.83, -0.1, 1.55, true)
  }],

  digits: ({ text }, _big, dark) => [{ yaw: [-0.32, 0.12], elev: 0.2, cy: -0.1, w: text.length * 1.32 + 0.3, h: 3.4, floor: -1.2 }, (put) => {
    const u = 0.22, n = text.length
    let i = 0
    ;[...text].forEach((letter, k) => {
      for (const { col, row } of dots(letter)) for (const z of [0, -u])
        put(i++, (k - (n - 1) / 2) * u * 6 + (col - 2) * u, 0.39 - row * u, z, u * 0.95, u * 0.95, u * 0.95, letter === '/' ? A : dark ? W : NAVY)
    })
  }],

  // the student sits on a few blocks and reads
  calm: () => [{ yaw: [0.3, 0.1], elev: 0.26, cy: -0.72, w: 4.4, h: 2.9 }, (put) => {
    let i = 0
    for (let a = 0; a < 6; a++) for (let b = 0; b < 3; b++) for (let l = 0; l < (a > 3 ? 1 : b === 0 && a < 2 ? 3 : 2); l++) {
      put(i, (a - 2.3) * 0.52, FLOOR + 0.25 + l * 0.5, (b - 1) * 0.52, 0.5, 0.48, 0.5, mixed(W, G, 0.2 + hash(i) * 0.5))
      i++
    }
    sheet(put, i, 0.12, -0.2, 0.98, 0.3, 0.6, { rows: 5, k: 3, tilt: 0.06, hit: 2, head: D })
  }],

  // your own bridge: only the frames stand, no answer has been given yet
  close: (_, big) => [{ yaw: [0.42, 0.24], elev: 0.34, cy: 0, w: big ? 13 : 12, h: 5 }, (put) => void bridge(put, Array<Plank>(5).fill('others'), { cols: 9, gate: true })],

  // start-up: the student sleeps and dreams of a city
  wake: ({ at, stop, city }) => [{ yaw: [0.16, 0.16], elev: 0.24, cy: 0.75, w: 8.9, h: 6, floor: FLOOR }, (put, float) => {
    let i = 0
    const up = at > 3, x = -2.55
    // the bed
    for (const s of [-1, 1]) for (const e of [-1, 1]) put(i++, x + s * 1.35, FLOOR + 0.12, e * 0.6, 0.18, 0.24, 0.18, K)
    for (let a = 0; a < 6; a++) put(i++, x + (a - 2.5) * 0.48, FLOOR + 0.36, 0, 0.475, 0.26, 1.42, D)
    for (let a = 0; a < 6; a++) for (let b = 0; b < 2; b++) put(i++, x + (a - 2.5) * 0.48, FLOOR + 0.61, (b - 0.5) * 0.68, 0.475, 0.24, 0.67, W)
    for (let b = 0; b < 3; b++) for (let l = 0; l < 3; l++) put(i++, x - 1.52, FLOOR + 0.5 + l * 0.42, (b - 1) * 0.48, 0.16, 0.41, 0.47, G)
    for (let b = 0; b < 2; b++) put(i++, x - 1.12, FLOOR + 0.83, (b - 0.5) * 0.5, 0.5, 0.2, 0.49, mixed(W, G, 0.2))
    // the blanket lies over the sleeper, and is thrown back in the morning
    for (let a = 0; a < 5; a++) for (let b = 0; b < 4; b++) {
      const h = up ? 0.13 : 0.3 + 0.44 * sin(((b + 0.5) / 4) * PI)
      put(i++, x + 0.06 + a * 0.31 + (up ? 0.25 : 0), FLOOR + 0.73 + h / 2, (b - 1.5) * 0.37, 0.305, h, 0.365, mixed(A, W, up ? 0.12 : 0.06 * (a % 2)))
    }
    if (!up) for (let l = 0; l < 2; l++) put(i++, x + 1.95, FLOOR + 0.24 + l * 0.4, 0.55, 0.52 - l * 0.08, 0.4, 0.34, SACK) // the packed rucksack
    // the moon, and the sun it turns into
    for (const q of [LEVEL, turnZ(PI / 4), turnZ(PI / 8), turnZ(-PI / 8)])
      put(i++, up ? 0.1 : -3.3 + at * 0.3, up ? 3.1 : 2.8 + at * 0.1, -2.4, up ? 1.1 : 0.72, up ? 1.1 : 0.72, 0.2, up ? A : W, q)
    if (up) return void building(put, i, CITIES[city].blocks, 2.35, FLOOR, -0.3, 1.95, true)
    const pale = (c: Colour) => (stop ? mixed(D, c, 0.5) : c), CX = 1.75, CY = 0.62
    for (const [k, [a, b, d]] of [[-2.75, -0.18, 0.17], [-2.15, 0.2, 0.27], [-1.35, 0.42, 0.4]].entries()) {
      float(i, k)
      put(i++, a, b, 0.5, d, d, d, pale(W))
    }
    const full = stop ? 0.72 : at === 0 ? 0.62 : 1
    for (const [n, y, half, d] of [[7, -0.02, 1.95, 0.9], [6, -0.36, 1.55, 0.8], [4, -0.66, 0.95, 0.62], [6, 0.02, 1.6, 0.6]])
      for (let k = 0; k < n; k++) {
        const e = 0.62 + 0.24 * hash(k * 3 + n), px = ((k + 0.5) / n - 0.5) * 2 * half
        float(i, k + n)
        put(i++, CX + px * full, CY + (y + 0.12 * (hash(k + n * 7) - 0.5)) * full, (d > 0.7 ? 0.35 : -0.35) + 0.3 * (hash(k + 4) - 0.5),
          e * full, e * 0.74 * full, d * full, pale(mixed(W, G, 0.18 * hash(k + n))))
      }
    if (at >= 2 && !stop) return void building(put, i, CITIES[city].blocks, CX, CY + 0.3, 0, 1.35, true)
    if (at === 1) for (let k = 0; k < 9; k++) put(i++, CX + (k - 4) * 0.3, CY + 0.5 + 0.22 * hash(k), 0, 0.27, 0.22 + 0.4 * hash(k), 0.27, mixed(W, G, 0.3)) // a town far away
  }],
}
const STEP = 0.2

/** one section of the page as the stage sees it: its name and what it shows now */
export type Scene = { [N in SceneName]: { name: N; state: Scenes[N] } }[SceneName]
/** dark: the section stands on a dark ground, so what is navy by day is white */
export const layout = ({ name, state }: Scene, big: boolean, dark = false) => (LAYOUTS[name] as Layout<unknown>)(state, big, dark)

/* ---------- the student ---------- */
export type Pose = 'stand' | 'look' | 'hop' | 'cheer' | 'wave' | 'sit' | 'sleep'
/** arm out left, right; arms forward; leg forward left, right; head down; lying */
export const POSE: Record<Pose, readonly number[]> = {
  stand: [0.1, 0.1, 0, 0, 0, 0, 0], look: [0.1, 0.35, -0.5, 0, 0, 0.3, 0], hop: [1.9, 1.9, 0, -0.75, 0.6, 0, 0], cheer: [2.6, 2.6, 0, 0, 0, -0.12, 0],
  wave: [0.12, 2.5, 0, 0, 0, 0, 0], sit: [0.1, 0.1, -1.05, -1.5, -1.5, 0.35, 0], sleep: [0, 0, -0.4, -0.2, 0.1, 0.1, 1],
}
/** turn: 1 looks along the bridge */
export interface Student { x: number; y: number; z: number; turn: number; size: number; pose: Pose }
const START = (planks: number) => (-planks / 2) * PITCH - 0.62

/** where the student stands in a section, or null where nobody stands */
export function student({ name, state }: Scene, big: boolean): Student | null {
  switch (name) {
    case 'hero': { // on the last met plank before the gap, looking into it
      const { kinds, shown } = state, gap = kinds.indexOf('not_met'), met = max(0, kinds.lastIndexOf('meets') + 1), on = Math.min(shown, met) - 1
      return { x: on < 0 ? -span(big) / 2 - 0.62 : spans(kinds, big)[on].x + 0.06, y: 0.1, z: 0.32, turn: 0.95, size: 1.2, pose: gap >= 0 && shown > gap ? 'look' : 'stand' }
    }
    case 'single': return { x: 1.05, y: FLOOR + 14 * STEP, z: 0.05, turn: -0.25, size: 0.95, pose: 'cheer' }
    case 'long': return { x: START(state.kinds.length), y: 0.1, z: 0.32, turn: 0.95, size: 1.12, pose: 'look' }
    case 'close': return { x: START(5), y: 0.1, z: 0.32, turn: 0.6, size: 1.12, pose: 'wave' }
    case 'calm': return { x: 0, y: FLOOR + 0.82, z: 0.42, turn: 0.2, size: 1.12, pose: 'sit' }
    case 'wake': return state.at > 3
      ? { x: 0.15, y: FLOOR, z: 0.9, turn: 0.15, size: 1.6, pose: 'cheer' }
      : { x: -1.75, y: FLOOR + 1.12, z: 0.12, turn: 0, size: 1.3, pose: 'sleep' }
    default: return null
  }
}
