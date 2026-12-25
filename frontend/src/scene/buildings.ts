// The universities: six generic kinds of building, not portraits of any university.
import * as T from 'three'
import { cylinder, dome, gable, Kit, type MaterialName, type Materials } from './kit'

const { PI, sin, cos, min } = Math

/** university names as the API writes them; one that is not listed gets a gabled house */
const TYPE = new Map<string, keyof typeof BUILD>([
  ['TUM', 'glass'], ['KIT', 'clock'], ['RWTH Aachen', 'gable'], ['Saarland University', 'columns'],
  ['TU Berlin', 'glass'], ['TU Darmstadt', 'clock'], ['TU Dresden', 'dome'], ['University of Stuttgart', 'towers'],
])
/** the second of two universities with the same kind of building gets other materials */
const OTHER = ['TU Darmstadt', 'TU Berlin']

type Range = [from: number, to: number]
/** windows on the face that looks to the river and on both sides */
function windows(k: Kit, [x0, x1]: Range, [y0, y1]: Range, [z0, z1]: Range, [nz, ny, nx]: [number, number, number], trim: MaterialName = 'white') {
  const wz = (z1 - z0) / nz, wy = (y1 - y0) / ny, wx = nx && (x1 - x0) / nx
  const a = min(wz * 0.5, 0.24), b = min(wy * 0.62, 0.42), w = min(wx * 0.5, 0.24)
  for (let j = 0; j < ny; j++) {
    const y = y0 + wy * (j + 0.5)
    for (let i = 0; i < nz; i++) {
      const z = z0 + wz * (i + 0.5)
      k.box(trim, 0.05, b + 0.08, a + 0.08, x0 - 0.005, y, z)
      k.box('glass', 0.05, b, a, x0 - 0.018, y, z)
      k.box(trim, 0.06, 0.02, a, x0 - 0.02, y + b * 0.12, z)
      k.box(trim, 0.1, 0.035, a + 0.13, x0 - 0.03, y - b / 2 - 0.05, z)
    }
    for (let i = 0; i < nx; i++) for (const [s, z] of [[-1, z0], [1, z1]]) {
      const x = x0 + wx * (i + 0.5)
      k.box(trim, w + 0.08, b + 0.08, 0.05, x, y, z + s * 0.005)
      k.box('glass', w, b, 0.05, x, y, z + s * 0.018)
    }
  }
}
function door(k: Kit, x: number) {
  k.box('white', 0.07, 0.74, 0.46, x - 0.01, 0.37, 0)
  k.box('dark', 0.07, 0.66, 0.34, x - 0.03, 0.33, 0)
  k.box('paving', 0.3, 0.07, 0.84, x - 0.14, 0.1, 0)
}

const BUILD = {
  glass(k: Kit, other: boolean) {
    const bars = other ? 'sand' : 'white'
    k.box('concrete', 1.7, 0.14, 2.5, 0.75, 0.12, 0)
    k.box('glass', 1.45, 2.1, 2.2, 0.75, 1.2, 0)
    for (let i = 0; i <= 3; i++) k.box(bars, 1.72, 0.1, 2.5, 0.75, 0.24 + i * 0.7, 0, 0.02)
    for (let i = 0; i <= 10; i++) k.box(bars, 0.07, 2.1, 0.045, -0.06, 1.28, -1.17 + i * 0.234)
    for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) k.box(bars, 0.045, 2.1, 0.07, 0.03 + i * 0.24, 1.28, s * 1.2)
    k.box('concrete', 0.8, 0.34, 1, 1, 2.5, 0.2, 0.02)
    k.box('steel', 0.5, 0.2, 0.4, 0.6, 2.45, -0.7)
    for (const z of [-0.2, 0.1]) k.add('steel', cylinder(0.012, 0.012, 0.7, 6), 0.9, 2.95, z)
    k.box('dark', 0.1, 0.6, 0.5, -0.02, 0.5, 0)
  },
  clock(k: Kit, other: boolean) {
    const wall = other ? 'stone' : 'brick'
    k.box(wall, 1.5, 1.5, 2.6, 0.85, 0.8, 0)
    windows(k, [0.1, 1.6], [0.22, 1.5], [-1.3, 1.3], [7, 2, 4])
    k.box('white', 1.62, 0.08, 2.72, 0.85, 1.56, 0)
    k.add('roof', gable(1.8, 0.8, 2.8), 0.85, 1.6, 0)
    // the tower with its spire
    k.box(wall, 0.82, 2.9, 0.82, 0.1, 1.45, 0)
    k.box('white', 0.94, 0.08, 0.94, 0.1, 2.9, 0)
    k.add(other ? 'copper' : 'slate', new T.ConeGeometry(0.66, 1.1, 4), 0.1, 3.48, 0, 0, PI / 4)
    k.add('steel', cylinder(0.012, 0.02, 0.4, 6), 0.1, 4.15, 0)
    // three clocks: to the river, and to both sides
    k.add('white', cylinder(0.25, 0.25, 0.04, 28), -0.32, 2.45, 0, 0, 0, PI / 2)
    k.add('dark', cylinder(0.012, 0.012, 0.2, 5), -0.35, 2.53, 0)
    k.add('dark', cylinder(0.012, 0.012, 0.14, 5), -0.35, 2.45, 0.06, PI / 2)
    for (const s of [-1, 1]) {
      k.add('white', cylinder(0.25, 0.25, 0.04, 28), 0.1, 2.45, s * 0.42, PI / 2)
      k.add('dark', cylinder(0.012, 0.012, 0.2, 5), 0.1, 2.53, s * 0.45)
      k.add('dark', cylinder(0.012, 0.012, 0.14, 5), 0.04, 2.45, s * 0.45, 0, 0, PI / 2)
    }
    windows(k, [-0.31, 0.5], [1.1, 2], [-0.41, 0.41], [2, 1, 0])
    door(k, -0.3)
  },
  gable(k: Kit) {
    k.box('white', 1.5, 1.7, 2.5, 0.8, 0.9, 0)
    windows(k, [0.05, 1.55], [0.3, 1.7], [-1.25, 1.25], [6, 2, 4], 'post')
    for (const z of [-1.22, -0.41, 0.41, 1.22]) k.box('post', 0.06, 1.7, 0.07, 0.04, 0.9, z)
    for (const y of [0.12, 0.98, 1.72]) k.box('post', 0.06, 0.08, 2.5, 0.04, y, 0)
    k.add('roof', gable(1.9, 1.35, 2.75), 0.8, 1.75, 0)
    for (const z of [-0.75, 0, 0.75]) {
      k.box('white', 0.5, 0.4, 0.4, 0.15, 2.1, z)
      k.box('glass', 0.04, 0.22, 0.22, -0.11, 2.1, z)
      k.add('roof', gable(0.5, 0.26, 0.6), 0.15, 2.3, z, 0, PI / 2)
    }
    for (const z of [0.8, -0.8]) k.box('brick', 0.2, 0.6, 0.2, 1.15, 2.95, z)
    door(k, 0.03)
  },
  columns(k: Kit) {
    k.box('stone', 1.6, 1.7, 2.6, 0.95, 0.95, 0)
    windows(k, [0.15, 1.75], [0.3, 1.7], [-1.3, 1.3], [7, 2, 4])
    for (let i = 0; i < 3; i++) k.box('stone', 0.22, 0.08, 1.9 - i * 0.1, -0.55 + i * 0.16, 0.06 + i * 0.08, 0)
    for (let i = 0; i < 6; i++) {
      const z = -0.75 + i * 0.3
      k.add('white', cylinder(0.07, 0.085, 1.35, 16), -0.12, 0.95, z)
      k.box('white', 0.2, 0.06, 0.2, -0.12, 1.65, z)
      k.box('white', 0.2, 0.06, 0.2, -0.12, 0.27, z)
    }
    k.box('white', 0.55, 0.16, 1.85, 0.05, 1.76, 0)
    k.add('stone', gable(1.95, 0.48, 0.6), 0.05, 1.84, 0, 0, PI / 2)
    k.box('white', 1.75, 0.1, 2.75, 0.95, 1.86, 0)
    k.add('slate', gable(1.7, 0.5, 2.7), 0.98, 1.9, 0)
    door(k, 0.14)
  },
  dome(k: Kit) {
    k.box('sand', 1.5, 1.4, 2.5, 0.85, 0.75, 0)
    windows(k, [0.1, 1.6], [0.2, 1.4], [-1.25, 1.25], [7, 2, 4])
    k.box('white', 1.6, 0.1, 2.6, 0.85, 1.48, 0)
    k.add('sand', cylinder(0.55, 0.6, 1.5, 28), 0.5, 1.6, 0)
    k.add('white', cylinder(0.63, 0.63, 0.1, 28), 0.5, 2.34, 0)
    k.add('copper', dome(0.56), 0.5, 2.38, 0)
    k.box('dark', 0.5, 0.5, 0.09, 0.28, 2.68, 0, 0.02)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 2 * PI
      k.box('glass', 0.05, 0.36, 0.13, 0.5 - cos(a) * 0.565, 1.95, sin(a) * 0.565, 0, a)
    }
    door(k, 0.08)
  },
  towers(k: Kit) {
    for (const [x, z, h] of [[1.05, -0.68, 3.3], [0.6, 0.62, 2.5]]) {
      k.box('concrete', 1.05, h, 1.05, x, h / 2, z, 0.02)
      windows(k, [x - 0.525, x + 0.525], [0.5, h - 0.1], [z - 0.525, z + 0.525], [4, Math.round(h * 2), 4], 'steel')
      k.box('white', 1.15, 0.1, 1.15, x, h, z)
      k.box('slate', 0.5, 0.24, 0.5, x, h + 0.12, z)
    }
    k.box('glass', 0.7, 0.62, 1.5, 0.1, 0.36, 0)
    k.box('white', 0.95, 0.09, 1.8, 0.1, 0.72, 0, 0.02)
  },
}

export function building(M: Materials, university: string): T.Group {
  const k = new Kit(M)
  k.box('paving', 3.3, 0.08, 3, 0.3, 0.02, 0, 0.03)
  BUILD[TYPE.get(university) ?? 'gable'](k, OTHER.includes(university))
  return k.build()
}
