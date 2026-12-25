// Shared tools of the scene: seeded noise, textures, materials, and a kit that merges shapes per material.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { COLOR, TEXTURE } from './config'

const { PI, sin, min, max, floor } = Math

export const clamp = (x: number, a = 0, b = 1) => min(b, max(a, x))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Lets the page scroll and answer taps between two steps of building. Throws when the scene is no longer wanted. */
export type Breathe = () => Promise<void>
export function breather(signal: AbortSignal, busy = 8): Breathe {
  let since = performance.now()
  return async () => {
    if (performance.now() - since > busy) {
      await new Promise((resolve) => setTimeout(resolve))
      since = performance.now()
    }
    if (signal.aborted) throw new Error('no longer wanted')
  }
}

/* ---------- chance: seeded, so the model is the same on every visit ---------- */
let seed = 7
/** R(): 0 to 1, R(a): 0 to a, R(a, b): a to b */
export function R(a = 1, b?: number): number {
  seed = (seed * 16807) % 2147483647
  const r = seed / 2147483647
  return b === undefined ? r * a : a + r * (b - a)
}
const TABLE = Float32Array.from({ length: 4096 }, () => R())
const START = seed
/** call before building a scene */
export const reseed = () => { seed = START }

const at = (x: number, y: number, z: number) => TABLE[(Math.imul(x, 1619) + Math.imul(y, 31337) + Math.imul(z, 6971)) & 4095]
/** smooth noise, -1 to 1 */
export function noise(x: number, y = 0, z = 0): number {
  const i = floor(x), j = floor(y), k = floor(z)
  const ease = (t: number) => t * t * (3 - 2 * t)
  const u = ease(x - i), v = ease(y - j), w = ease(z - k)
  const row = (b: number, c: number) => lerp(at(i, j + b, k + c), at(i + 1, j + b, k + c), u)
  return lerp(lerp(row(0, 0), row(1, 0), v), lerp(row(0, 1), row(1, 1), v), w) * 2 - 1
}
/** several layers of noise */
export function fbm(x: number, y: number, z: number, layers = 4): number {
  let sum = 0
  for (let a = 0.5; layers--; a /= 2, x *= 2.03, y *= 2.03, z *= 2.03) sum += a * noise(x, y, z)
  return sum
}
/** the same, with edges that fit together */
function tile(u: number, v: number, f: number, s = 0): number {
  const n = (a: number, b: number) => fbm(a * f, b * f, s, 3)
  return lerp(lerp(n(u, v), n(u - 1, v), u), lerp(n(u, v - 1), n(u - 1, v - 1), u), v)
}

/* ---------- textures ---------- */
type Repeat = [number, number]
export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, colour = true, repeat?: Repeat): T.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')
  if (!g) throw new Error('no 2d canvas')
  draw(g)
  const texture = new T.CanvasTexture(canvas)
  texture.anisotropy = 8
  if (colour) texture.colorSpace = T.SRGBColorSpace
  if (repeat) {
    texture.wrapS = texture.wrapT = T.RepeatWrapping
    texture.repeat.set(...repeat)
  }
  return texture
}
/** a texture from a function: (u, v) to red, green, blue */
const pixels = (f: (u: number, v: number) => [number, number, number], colour: boolean, repeat?: Repeat, n = 256) =>
  canvasTexture(n, n, (g) => {
    const image = g.createImageData(n, n)
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
      const [r, gr, b] = f(x / n, y / n)
      image.data[i] = r
      image.data[i + 1] = gr
      image.data[i + 2] = b
      image.data[i + 3] = 255
    }
    g.putImageData(image, 0, 0)
  }, colour, repeat)
const grey = (f: (u: number, v: number) => number) => (u: number, v: number): [number, number, number] => {
  const x = f(u, v)
  return [x, x, x]
}

const grain = (u: number, v: number, s: number) => {
  const wave = noise(u * 5 + s, v * 1.3, s) * 0.16
  return 0.5 + 0.5 * sin((u + wave) * 46 + noise(u * 30, v * 2.2, s) * 2.4)
}
const wood = (s: number) => pixels((u, v) => {
  const k = lerp(0.8, 1.04, grain(u, v, s)), n = noise(u * 90, v * 5, s) * 9
  return [TEXTURE.wood[0] * k + n, TEXTURE.wood[1] * k + n, TEXTURE.wood[2] * k + n]
}, true)
const brickWall = () => canvasTexture(256, 256, (g) => {
  g.fillStyle = TEXTURE.mortar
  g.fillRect(0, 0, 256, 256)
  const [r, gr, b] = TEXTURE.brick
  for (let row = 0; row < 16; row++) for (let col = -1; col < 8; col++) {
    const k = R(-16, 16)
    g.fillStyle = '#' + new T.Color().setRGB((r + k) / 255, (gr + k * 0.7) / 255, (b + k * 0.6) / 255, T.SRGBColorSpace).getHexString()
    g.fillRect(col * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14)
  }
}, true, [1.1, 1.1])

/* ---------- materials ---------- */
export async function materials(breathe: Breathe) {
  const woodBump = pixels(grey((u, v) => 150 * grain(u, v, 3) + 60 + noise(u * 110, v * 6, 1) * 34), false)
  await breathe()
  const grass = pixels((u, v) => {
    const n = tile(u, v, 7) * 46 + tile(u, v, 40, 3) * 38
    return [TEXTURE.grass[0] + n, TEXTURE.grass[1] + n, TEXTURE.grass[2] + n * 0.5]
  }, true, [0.16, 0.16])
  await breathe()
  const rough = pixels(grey((u, v) => 128 + tile(u, v, 18) * 190), false, [0.45, 0.45])
  await breathe()
  const ripple = pixels((u, v) => {
    const e = 0.012, f = (a: number, b: number) => tile((a + 1) % 1, (b + 1) % 1, 9, 5)
    return [128 - (f(u + e, v) - f(u - e, v)) * 330, 128 - (f(u, v + e) - f(u, v - e)) * 330, 235]
  }, false, [2, 3.4])
  const woods: T.CanvasTexture[] = []
  for (const s of [1, 4, 9, 14, 21, 31]) {
    await breathe()
    woods.push(wood(s))
  }
  const [, red, , , post, plinth] = woods

  const S = (o: T.MeshStandardMaterialParameters) => new T.MeshStandardMaterial({ roughness: 0.85, ...o })
  return {
    wood: woods.slice(0, 4).map((map) => S({ map, bumpMap: woodBump, bumpScale: 1.4, roughness: 0.62 })),
    post: S({ map: post, color: COLOR.post, bumpMap: woodBump, bumpScale: 1.5, roughness: 0.75 }),
    plinth: S({ map: plinth, color: COLOR.plinth, bumpMap: woodBump, bumpScale: 0.5, roughness: 0.42 }),
    rope: S({ color: COLOR.rope, roughness: 1 }),
    red: S({ map: red, color: COLOR.red, bumpMap: woodBump, bumpScale: 1.2, roughness: 0.5 }),
    ask: S({ color: COLOR.ask, roughness: 0.16, transparent: true, opacity: 0.66, emissive: COLOR.askGlow, emissiveIntensity: 0.25, depthWrite: false }),
    frame: S({ color: COLOR.frame, roughness: 0.38, metalness: 0.25 }),
    grass: S({ map: grass, color: COLOR.grass, bumpMap: rough, bumpScale: 5, roughness: 1 }),
    rock: S({ vertexColors: true, bumpMap: rough, bumpScale: 5, roughness: 0.95 }),
    boulder: S({ color: COLOR.boulder, bumpMap: rough, bumpScale: 3, roughness: 0.9 }),
    path: S({ color: COLOR.path, bumpMap: rough, bumpScale: 3, roughness: 1 }),
    paving: S({ color: COLOR.paving, bumpMap: rough, bumpScale: 1.5, roughness: 0.9 }),
    water: S({ color: COLOR.water, roughness: 0.12, envMapIntensity: 0.62, normalMap: ripple, normalScale: new T.Vector2(0.3, 0.3) }),
    brick: S({ map: brickWall(), roughness: 0.9 }),
    stone: S({ color: COLOR.stone, bumpMap: rough, bumpScale: 1.4 }),
    white: S({ color: COLOR.white }),
    concrete: S({ color: COLOR.concrete, bumpMap: rough, bumpScale: 1 }),
    sand: S({ color: COLOR.sand, bumpMap: rough, bumpScale: 1.2 }),
    roof: S({ color: COLOR.roof, bumpMap: rough, bumpScale: 3, roughness: 0.8 }),
    slate: S({ color: COLOR.slate, roughness: 0.6 }),
    copper: S({ color: COLOR.copper, roughness: 0.55 }),
    glass: S({ color: COLOR.glass, roughness: 0.06, metalness: 0.2, emissive: COLOR.glassGlow, emissiveIntensity: 0 }),
    dark: S({ color: COLOR.dark, roughness: 0.5 }),
    steel: S({ color: COLOR.steel, roughness: 0.35, metalness: 0.7 }),
    coat: S({ color: COLOR.coat, roughness: 0.38 }),
    skin: S({ color: COLOR.skin, roughness: 0.5 }),
    hair: S({ color: COLOR.hair, roughness: 0.6 }),
    jeans: S({ color: COLOR.jeans, roughness: 0.9 }),
    boot: S({ color: COLOR.boot, roughness: 0.5 }),
    pack: S({ color: COLOR.pack, roughness: 0.7 }),
    suitcase: S({ color: COLOR.suitcase, roughness: 0.3 }),
    bark: S({ color: COLOR.bark, roughness: 1 }),
    leaf: S({ roughness: 0.95, flatShading: true }),
    tuft: S({ roughness: 1, side: T.DoubleSide }),
    lamp: S({ color: COLOR.lamp, emissive: COLOR.lampGlow, emissiveIntensity: 0 }),
  }
}
export type Materials = Awaited<ReturnType<typeof materials>>
export type MaterialName = Exclude<keyof Materials, 'wood'>

export function freeMaterial(m: T.Material) {
  for (const value of Object.values(m)) if (value instanceof T.Texture) value.dispose()
  m.dispose()
}
/** frees the shapes under `root`, and the materials that are not in `shared` */
export function freeTree(root: T.Object3D, shared: ReadonlySet<T.Material>) {
  root.traverse((o) => {
    if (o instanceof T.InstancedMesh) o.dispose()
    if (o instanceof T.Light) o.dispose()
    if (!(o instanceof T.Mesh)) return
    o.geometry.dispose()
    const own = o.material as T.Material // every mesh here has exactly one
    if (!shared.has(own)) freeMaterial(own)
  })
}

/* ---------- shapes ---------- */
/** collects shapes per material, then becomes a few merged meshes */
export class Kit {
  private by = new Map<MaterialName, T.BufferGeometry[]>()
  constructor(private M: Materials) {}

  add(material: MaterialName, shape: T.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    const g = shape.index ? shape.toNonIndexed() : shape.clone()
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz)).setPosition(x, y, z))
    const shapes = this.by.get(material)
    if (shapes) shapes.push(g)
    else this.by.set(material, [g])
    return this
  }
  /** a box, with round edges when `r` is given */
  box(material: MaterialName, w: number, h: number, d: number, x: number, y: number, z: number, r = 0, ry = 0): this {
    return this.add(material, r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), x, y, z, 0, ry)
  }
  build(group = new T.Group()): T.Group {
    for (const [name, shapes] of this.by) {
      const mesh = new T.Mesh(mergeGeometries(shapes), this.M[name])
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
    }
    return group
  }
}
export const cylinder = (top: number, bottom: number, h: number, sides = 14) => new T.CylinderGeometry(top, bottom, h, sides)
export const ball = (r: number) => new T.SphereGeometry(r, 24, 16)
/** a roof with its ridge along z */
export function gable(w: number, h: number, d: number): T.BufferGeometry {
  const outline = new T.Shape([new T.Vector2(-w / 2, 0), new T.Vector2(w / 2, 0), new T.Vector2(0, h)])
  return new T.ExtrudeGeometry(outline, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2)
}
/** a dome: the upper half of a ball */
export const dome = (r: number) => new T.SphereGeometry(r, 32, 16, 0, 2 * PI, 0, PI / 2)
