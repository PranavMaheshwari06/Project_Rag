// The land: two banks with their cliffs, the river, rocks, the road, trees and grass.
import * as T from 'three'
import { BANK_X, DEPTH, FLOOR, GAP, L, LAND, OUT_L, OUT_R, WATER } from './config'
import { cylinder, fbm, Kit, lerp, noise, R, smooth, type Breathe, type Materials } from './kit'

const { PI, sin, cos, max, abs, floor, sqrt } = Math
type Point = [number, number, number]

/** where a bank ends above the river */
const edge = (side: number, z: number) => side * (L / 2 - 0.12 + 0.3 * fbm(z * 0.5, side * 9, 0) + 0.12 * noise(z * 2.1, side))
/** how high the grass is */
const height = (x: number, z: number) => {
  const out = abs(x) - L / 2
  const hill = max(smooth(3.9, 6, out), smooth(8.2, 9.6, abs(z)) * smooth(0.8, 2, out))
  return hill * (0.55 + 0.75 * noise(x * 0.33 + 4, z * 0.3, 2)) + 0.05 * noise(x * 1.7, z * 1.7) * smooth(0.3, 1, out)
}

/** a surface of nu by nv fields, bent by `f`; `flip` turns its front side over */
function surface(nu: number, nv: number, f: (u: number, v: number) => Point, flip = false, colour?: (...p: Point) => Point): T.BufferGeometry {
  const position: number[] = [], uv: number[] = [], colours: number[] = [], index: number[] = []
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = f(i / nu, j / nv)
    position.push(...p)
    uv.push(p[0] + p[1], p[2] + p[1])
    if (colour) colours.push(...colour(...p))
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, d = a + nu + 1, e = d + 1
    index.push(a, d, b, b, d, e)
  }
  if (flip) index.reverse()
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  if (colour) g.setAttribute('color', new T.Float32BufferAttribute(colours, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** the colour of a cliff: layers of rock, earth under the grass, darker where it is wet */
function cliff() {
  const layers = LAND.strata.map((c) => new T.Color(c)), soil = new T.Color(LAND.soil), turf = new T.Color(LAND.turf)
  return (x: number, y: number, z: number): Point => {
    const t = (y - FLOOR) * 1.9 + noise(x * 0.5, z * 0.45) * 0.55, i = floor(t), layer = (n: number) => layers[((n % 6) + 6) % 6]
    const c = layer(i).clone().lerp(layer(i + 1), smooth(0.75, 1, t - i))
    const below = height(x, z) - y
    if (below < 0.42) c.lerp(soil, smooth(0.42, 0.3, below))
    if (below < 0.1) c.copy(turf)
    if (y < WATER + 0.3) c.multiplyScalar(0.62)
    const k = 1 + noise(x * 3, y * 6, z * 3) * 0.12
    return [c.r * k, c.g * k, c.b * k]
  }
}

function bank(M: Materials, side: number): T.Group {
  const group = new T.Group(), out = side < 0 ? OUT_L : OUT_R, D = DEPTH, rock = cliff()
  const add = (shape: T.BufferGeometry, m: T.Material) => {
    const mesh = new T.Mesh(shape, m)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  add(surface(46, 110, (u, v) => {
    const z = lerp(-D, D, v), x = lerp(edge(side, z), out, u)
    return [x, height(x, z), z]
  }, side < 0), M.grass)
  // the cliff to the river
  add(surface(26, 190, (u, v) => {
    const z = lerp(-D, D, v), y = lerp(height(edge(side, z), z), FLOOR, u), ends = smooth(D, D - 0.5, abs(z)), k = smooth(0, 0.12, u) * ends
    const rough = abs(noise(z * 1.1, y * 0.9, side * 3)) * 0.75 + fbm(z * 2.4, y * 3.4, side) * 0.5
    return [edge(side, z) - side * (k * (rough * 0.85 - 0.16) + u * 0.55 * ends), y, z]
  }, side > 0, rock), M.rock)
  // the cut sides of the model
  for (const e of [-1, 1]) add(surface(60, 22, (u, v) => {
    const z = e * D, x = lerp(edge(side, z), out, u)
    return [x, lerp(height(x, z), FLOOR, v), z]
  }, side > 0 !== e > 0, rock), M.rock)
  add(surface(100, 22, (u, v) => {
    const z = lerp(-D, D, u)
    return [out, lerp(height(out, z), FLOOR, v), z]
  }, side > 0, rock), M.rock)
  return group
}

type Tree = [x: number, z: number, size: number, kind: 'fir' | 'leaf']
type Tuft = [x: number, z: number, flower: boolean]

function trees(M: Materials, list: Tree[]): T.Group {
  const trunks = new Kit(M), clumps: [...Point, number, T.Color][] = []
  for (const [x, z, k, kind] of list) {
    const y = height(x, z), base = new T.Color(kind === 'fir' ? LAND.fir : LAND.leaf[R() < 0.5 ? 0 : 1])
    const tint = () => base.clone().offsetHSL(R(-0.02, 0.02), R(-0.08, 0.08), R(-0.07, 0.09))
    if (kind === 'fir') {
      trunks.add('bark', cylinder(0.05, 0.08, 0.5 * k, 7), x, y + 0.2 * k, z)
      for (let i = 0; i < 230; i++) {
        const t = sqrt(R()), a = R(2 * PI), layer = (1 - (((1 - t) * 5) % 1)) * 0.13, r = (t * 0.52 + layer * t) * k
        clumps.push([x + cos(a) * r, y + (0.34 + (1 - t) * 1.75) * k - layer * k * 0.6, z + sin(a) * r, R(0.06, 0.1) * k, tint()])
      }
      continue
    }
    trunks.add('bark', cylinder(0.05 * k, 0.09 * k, 0.8 * k, 7), x, y + 0.4 * k, z)
    for (let b = 0; b < 5; b++) { // a crown in the middle and four around it
      const a = b * 2.4, bx = b ? cos(a) * 0.3 * k : 0, bz = b ? sin(a) * 0.3 * k : 0
      const by = (b ? 1 + R(-0.14, 0.16) : 1.32) * k, br = (b ? 0.34 : 0.4) * k
      for (let i = 0; i < 74; i++) {
        const u = R(-1, 1), w = R(2 * PI), c = sqrt(1 - u * u)
        clumps.push([x + bx + c * cos(w) * br, y + by + u * br * 0.9, z + bz + c * sin(w) * br, R(0.07, 0.115) * k, tint()])
      }
    }
  }
  const leaves = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), M.leaf, clumps.length)
  const at = new T.Object3D()
  clumps.forEach(([x, y, z, r, colour], i) => {
    at.position.set(x, y, z)
    at.rotation.set(R(6), R(6), R(6))
    at.scale.set(r, r * R(0.7, 1.1), r)
    at.updateMatrix()
    leaves.setMatrixAt(i, at.matrix)
    leaves.setColorAt(i, colour)
  })
  leaves.castShadow = leaves.receiveShadow = true
  return trunks.build(new T.Group().add(leaves))
}

function grass(M: Materials, list: Tuft[]): T.InstancedMesh {
  // three thin triangles each
  const position: number[] = []
  for (let i = 0; i < 3; i++) {
    const c = cos(i * 2.1), d = sin(i * 2.1)
    position.push(-c * 0.02, 0, -d * 0.02, c * 0.02, 0, d * 0.02, c * 0.03 + d * 0.03, 0.15, d * 0.03 - c * 0.03)
  }
  const blades = new T.BufferGeometry()
  blades.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  blades.setAttribute('normal', new T.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  const mesh = new T.InstancedMesh(blades, M.tuft, list.length), at = new T.Object3D()
  list.forEach(([x, z, flower], i) => {
    const k = R(0.6, 1.5)
    at.position.set(x, height(x, z) - 0.01, z)
    at.rotation.set(0, R(6), 0)
    at.scale.set(k, k * R(0.6, 1.2), k)
    at.updateMatrix()
    mesh.setMatrixAt(i, at.matrix)
    mesh.setColorAt(i, flower ? new T.Color(LAND.flowers[floor(R(3))]) : new T.Color(LAND.blade).offsetHSL(R(-0.03, 0.02), 0, R(-0.1, 0.08)))
  })
  mesh.receiveShadow = true
  return mesh
}

/** everything that stays when the bridges change */
export async function land(M: Materials, breathe: Breathe): Promise<T.Group> {
  const group = new T.Group(), k = new Kit(M)
  k.box('plinth', OUT_R - OUT_L + 0.9, 0.62, DEPTH * 2 + 0.9, (OUT_L + OUT_R) / 2, FLOOR - 0.29, 0, 0.08)
  for (let i = 0; i < 26; i++) { // boulders in the water
    const side = R() < 0.5 ? -1 : 1, z = R(-9, 9), shape = new T.IcosahedronGeometry(R(0.12, 0.42), 3), p = shape.attributes.position
    for (let j = 0; j < p.count; j++) {
      const a = p.getX(j), b = p.getY(j), c = p.getZ(j), f = 1 + 0.55 * noise(a * 4 + i, b * 4, c * 4)
      p.setXYZ(j, a * f, b * f * 0.7, c * f)
    }
    shape.computeVertexNormals()
    k.add('boulder', shape, side * R(3.2, 4.3), WATER, z, R(3), R(3), R(3))
  }
  k.add('path', surface(4, 80, (u, v) => { // the road along the student's bank
    const z = lerp(-9.55, 9.55, v), x = BANK_X + 0.25 * noise(z * 0.3, -1) + (u - 0.5) * (0.85 + 0.12 * noise(z * 2, u))
    return [x, height(x, z) + 0.035, z]
  }, true))
  group.add(k.build())
  for (const side of [-1, 1]) {
    await breathe()
    group.add(bank(M, side))
  }
  await breathe()

  const water = new T.Mesh(new T.BoxGeometry(L + 1, WATER - FLOOR, DEPTH * 2 - 0.02), M.water)
  water.position.y = (WATER + FLOOR) / 2
  water.receiveShadow = true
  group.add(water)

  const wood: Tree[] = []
  for (let n = 0; n < 900 && wood.length < 44; n++) {
    const x = wood.length % 2 ? R(9.9, 11.7) : R(-10.9, -8.3), z = R(-9.1, 9.1)
    if (wood.every(([a, b]) => (a - x) ** 2 + (b - z) ** 2 > 1.1)) wood.push([x, z, R(0.75, 1.25), R() < 0.42 ? 'fir' : 'leaf'])
  }
  for (const [x, z, size] of [[6.4, 9, 0.8], [8.3, 9.1, 1], [6.6, -9, 1], [8.6, -9, 1.1], [-6, -9, 1.1], [-7.8, -9.1, 0.9], [-8, 9, 0.85]])
    wood.push([x, z, size, R() < 0.5 ? 'fir' : 'leaf'])
  const tufts: Tuft[] = []
  for (let i = 0; i < 5200; i++) {
    const side = R() < 0.5 ? -1 : 1, x = side * R(5.05, 11.9), z = R(-9.5, 9.5)
    const onRoad = side < 0 && abs(x - BANK_X) < 0.62
    const atHouse = side > 0 && x < 8.9 && abs(z) < 8.8 && abs((((z + 50 * GAP) % GAP) + GAP) % GAP - GAP / 2) > 0.35
    if (x > OUT_L + 0.1 && !onRoad && !atHouse) tufts.push([x, z, R() < 0.05])
  }
  await breathe()
  group.add(trees(M, wood))
  await breathe()
  group.add(grass(M, tufts))

  const props = new Kit(M)
  for (const z of [-1.75, 5.25]) { // two benches
    for (const s of [-1, 1]) props.box('dark', 0.3, 0.3, 0.05, -8, 0.17, z + s * 0.4)
    for (let i = 0; i < 3; i++) props.box('post', 0.09, 0.035, 1.05, -8.1 + i * 0.1, 0.33, z, 0.01)
    for (let i = 0; i < 2; i++) props.box('post', 0.03, 0.09, 1.05, -8.17, 0.47 + i * 0.13, z, 0.01)
  }
  // a rowing boat
  props.add('white', new T.SphereGeometry(0.5, 24, 12, 0, 2 * PI, PI / 2, PI / 2).scale(0.42, 0.5, 1.25), 1.4, WATER + 0.17, 4.6, 0, 0.35)
  props.box('post', 0.34, 0.03, 0.16, 1.4, WATER + 0.13, 4.6, 0, 0.35)
  props.box('post', 0.4, 0.03, 0.16, 1.55, WATER + 0.13, 5, 0, 0.35)
  props.add('post', cylinder(0.014, 0.014, 1.3, 6), 1.4, WATER + 0.2, 4.75, 0, 0.5, PI / 2)
  return group.add(props.build())
}
