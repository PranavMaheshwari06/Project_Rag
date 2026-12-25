// One bridge: ropes, planks, the gate and the town sign.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Kind } from '../ui/icons'
import { deckY, L, SIGN, SIGN_FONT, X0 } from './config'
import { canvasTexture, cylinder, Kit, lerp, type Materials } from './kit'

const { PI, abs } = Math

class Line extends T.Curve<T.Vector3> {
  constructor(private f: (t: number) => [number, number, number]) { super() }
  getPoint(t: number, out = new T.Vector3()) { return out.set(...this.f(t)) }
}

/** the ropes and posts, with an upright rope at each plank; `n` is the number of planks */
export function ropes(M: Materials, n: number): T.Group {
  const k = new Kit(M), side = 0.92, foot = 0.74
  const top = (x: number) => 1.22 - 0.72 * (1 - ((2 * x) / L) ** 2)
  const rope = (f: (t: number) => [number, number, number], r: number, parts = 60) => k.add('rope', new T.TubeGeometry(new Line(f), parts, r, 7))
  const along = (t: number) => lerp(-L / 2 - 0.1, L / 2 + 0.1, t)
  for (const s of [-1, 1]) {
    rope((t) => [along(t), top(along(t)), s * side], 0.034)
    rope((t) => [along(t), deckY(along(t)) - 0.09, s * foot], 0.04)
    for (let i = 0; i <= n; i++) {
      const x = X0 + (i * L) / n
      if (abs(x) < L / 2 - 0.05) rope((t) => [x, lerp(top(x), deckY(x) - 0.09, t), s * lerp(side, foot, t)], 0.013, 1)
    }
    for (const e of [-1, 1]) {
      const x = e * (L / 2 + 0.12)
      k.add('post', cylinder(0.085, 0.1, 1.9, 12), x, 0.5, s * side)
      k.add('post', new T.SphereGeometry(0.1, 14, 10), x, 1.46, s * side)
      k.add('rope', new T.TorusGeometry(0.1, 0.028, 8, 18), x, 1.24, s * side, PI / 2)
      rope((t) => [x + e * t * 0.95, 1.24 * (1 - t), s * (side + 0.1 * t)], 0.02, 6)
    }
  }
  for (const e of [-1, 1]) k.box('post', 0.5, 0.12, 1.95, e * (L / 2 + 0.16), 0.1, 0, 0.03)
  return k.build()
}

/** the gate at the far end: it stays shut, because only the university opens it */
export function gate(M: Materials): T.Group {
  const k = new Kit(M), x = 5.66
  for (const s of [-1, 1]) {
    k.box('post', 0.16, 1.25, 0.16, x, 0.6, s * 0.86, 0.02)
    k.box('steel', 0.19, 0.05, 0.19, x, 1.25, s * 0.86, 0.01)
    for (const y of [0.3, 0.86]) k.box('post', 0.05, 0.09, 0.74, x, y, s * 0.4, 0.01)
    for (let i = 0; i < 5; i++) k.box('white', 0.04, 0.84 + 0.035 * (4 - i), 0.1, x - 0.04, 0.58 + 0.0175 * (4 - i), s * (0.09 + i * 0.155), 0.01)
  }
  k.box('steel', 0.05, 0.1, 0.16, x - 0.08, 0.62, 0, 0.01)
  return k.build()
}

/** the path to the bridge and a lantern beside it */
export function approach(M: Materials): T.Group {
  const k = new Kit(M)
  k.add('path', new T.BoxGeometry(1.5, 0.03, 0.8), -5.95, 0.04, 0)
  k.add('path', new T.BoxGeometry(1.1, 0.03, 1), 5.75, 0.04, 0)
  k.add('dark', cylinder(0.03, 0.04, 1.5, 8), -5.65, 0.75, -1.25)
  k.add('lamp', new RoundedBoxGeometry(0.17, 0.24, 0.17, 2, 0.03), -5.65, 1.6, -1.25)
  k.add('dark', new T.ConeGeometry(0.17, 0.13, 4), -5.65, 1.78, -1.25, 0, PI / 4)
  return k.build()
}

/** a town sign with two lines of text, and the material that glows at night */
export function sign(M: Materials, [first, second]: readonly [string, string]): { group: T.Group; face: T.MeshStandardMaterial } {
  const w = 1024, h = 512
  const map = canvasTexture(w, h, (g) => {
    g.fillStyle = SIGN.face
    g.fillRect(0, 0, w, h)
    g.strokeStyle = g.fillStyle = SIGN.ink
    g.lineWidth = 18
    g.beginPath()
    g.roundRect(26, 26, w - 52, h - 52, 46)
    g.stroke()
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const write = (text: string, y: number, size: number) => {
      do g.font = `700 ${size}px ${SIGN_FONT}`
      while (g.measureText(text).width > w - 130 && (size -= 4) > 20)
      g.fillText(text, w / 2, y)
    }
    write(first, 196, 200)
    write(second, 370, 104)
  })
  const k = new Kit(M)
  k.box('steel', 0.05, 1.1, 2.1, 0.03, 0, 0, 0.02)
  for (const s of [-1, 1]) k.add('steel', cylinder(0.035, 0.035, 2.7, 10), 0.08, -0.62, s * 0.75)
  const group = k.build()
  const face = new T.MeshStandardMaterial({ map, roughness: 0.35, emissive: SIGN.glow, emissiveMap: map, emissiveIntensity: 0 })
  const front = new T.Mesh(new T.PlaneGeometry(2.06, 1.06), face)
  front.rotation.y = -PI / 2
  front.position.x = -0.001
  front.receiveShadow = true
  group.add(front)
  return { group, face }
}

/** the shape of a plank of width `w`: solid, or an empty frame for what only the university decides */
export function plankShape(kind: Kind, w: number): T.BufferGeometry {
  const depth = 1.66, bar = 0.1
  if (kind !== 'others') return new RoundedBoxGeometry(w, 0.13, depth, 3, 0.035)
  const sides = [-1, 1].flatMap((s) => [
    new RoundedBoxGeometry(bar, 0.1, depth, 3, 0.02).translate((s * (w - bar)) / 2, 0, 0),
    new RoundedBoxGeometry(w - bar, 0.1, bar, 3, 0.02).translate(0, 0, (s * (depth - bar)) / 2),
  ])
  return mergeGeometries(sides)
}
export const plankMaterial = (M: Materials, kind: Kind, i: number) => ({ meets: M.wood[i % 4], you: M.ask, not_met: M.red, others: M.frame })[kind]
