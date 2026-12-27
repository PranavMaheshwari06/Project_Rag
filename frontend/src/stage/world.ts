// The 3D stage itself: one set of blocks. Each section of the page has a layout (layouts.ts); scrolling moves the blocks
// from one layout into the next. Draws only when asked to, and says whether something still moves.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { LIGHT, STAGE, STUDENT } from './config'
import { cityX, FLOOR, hash, layout, LEVEL, PITCH, POSE, RAIL, student, W, type Scene, type View } from './layouts'
import { clamp } from './story'

const { sin, cos, PI, max, min, exp, abs } = Math
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => t * t * (3 - 2 * t)
const near = (v: number, to: number, by = 0.003) => (abs(v - to) < by ? to : v)

export interface Shot {
  scene: Scene
  /** its place on the screen, in pixels */
  rect: { left: number; top: number; width: number; height: number }
  /** the section stands on a dark ground */
  dark: boolean
  /** how far the section has scrolled, 0 to 1 */
  p: number
  /** the requirement the marker stands above, or -1 */
  mark: number
}
export interface Frame { a: Shot; b: Shot; t: number; pointer: number }
export interface World {
  /** draws one picture; true while something still moves */
  frame(now: number, dt: number, shots: Frame): boolean
  resize(): void
  dispose(): void
  readonly memory: { geometries: number; textures: number }
}
interface Built { view: View & { floor: number }; P: Float32Array; Q: Float32Array; S: Float32Array; C: Float32Array; floats: Map<number, number> }
/** the biggest layouts need fewer (layouts.test.ts) */
export const BLOCKS = { big: 1260, small: 860 }
const WIDE = 768

/** Chrome draws in software when there is no graphics card, even when asked not to: correct, but far too slow. */
export function inSoftware(context: Pick<WebGL2RenderingContext, 'getExtension' | 'getParameter' | 'RENDERER'>): boolean {
  const info = context.getExtension('WEBGL_debug_renderer_info')
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER)))
}

export function createWorld(canvas: HTMLCanvasElement, { still }: { still: boolean }): World {
  // a slow graphics card gets the plain page instead
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true })
  if (!context) throw new Error('no fast WebGL 2')
  if (inSoftware(context)) {
    context.getExtension('WEBGL_lose_context')?.loseContext()
    throw new Error('no graphics card')
  }
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true })
  const big = innerWidth >= WIDE, N = big ? BLOCKS.big : BLOCKS.small
  renderer.setClearColor(0, 0)
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, 0.1, 80), group = new THREE.Group()
  const sky = new THREE.HemisphereLight(LIGHT.sun, LIGHT.ground, 1.7), fill = new THREE.DirectionalLight(LIGHT.sun, 0.45), sun = new THREE.DirectionalLight(LIGHT.sun, 2.4)
  fill.position.set(5, 2.5, 6)
  sun.position.set(-4, 8, 5)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(big ? 2048 : 1024)
  sun.shadow.radius = 5
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.025
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 24 })
  const shade = new THREE.ShadowMaterial({ opacity: 0.2 }), ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), shade)
  ground.rotation.x = -PI / 2
  ground.receiveShadow = true

  const cube = new RoundedBoxGeometry(1, 1, 1, 1, 0.07), paint = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0 })
  const mesh = new THREE.InstancedMesh(cube, paint, N)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3)
  group.add(mesh)
  scene.add(sky, fill, sun, ground, group)

  /* ---------- the student, the train and the marker: single blocks with joints, on the same ground as the bridge ---------- */
  const materials = new Map<string, THREE.MeshStandardMaterial>()
  const box = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, colour: string) => {
    if (!materials.has(colour)) materials.set(colour, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.55, metalness: 0 }))
    const m = new THREE.Mesh(cube, materials.get(colour))
    m.position.set(x, y, z)
    m.scale.set(w, h, d)
    m.castShadow = m.receiveShadow = true
    parent.add(m)
    return m
  }
  const joint = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const g = new THREE.Group()
    g.position.set(x, y, z)
    parent.add(g)
    return g
  }
  const { jacket, trousers, skin, hair, shoe, bag: cloth } = STUDENT
  const body = joint(mesh, 0, 0, 0)
  const legs = [-1, 1].map((s) => {
    const g = joint(body, s * 0.105, 0.42, 0)
    box(g, 0, -0.19, 0, 0.18, 0.4, 0.2, trousers)
    box(g, 0, -0.38, 0.04, 0.18, 0.09, 0.28, shoe)
    return g
  })
  box(body, 0, 0.62, 0, 0.42, 0.44, 0.27, jacket)
  const bag = box(body, 0, 0.64, -0.23, 0.34, 0.4, 0.18, cloth)
  const arms = [-1, 1].map((s) => {
    const g = joint(body, s * 0.265, 0.79, 0)
    box(g, 0, -0.14, 0, 0.12, 0.32, 0.15, jacket)
    box(g, 0, -0.34, 0, 0.11, 0.1, 0.13, skin)
    return g
  })
  const head = joint(body, 0, 0.86, 0)
  box(head, 0, 0.17, 0, 0.32, 0.3, 0.3, skin)
  box(head, 0, 0.34, -0.02, 0.35, 0.1, 0.34, hair)
  box(head, 0, 0.22, -0.13, 0.35, 0.24, 0.1, hair)
  for (const s of [-1, 1]) box(head, s * 0.075, 0.17, 0.15, 0.04, 0.05, 0.02, hair)
  const train = joint(mesh, 0, RAIL + 0.03, 1.05)
  for (const x of [-0.56, 0, 0.56]) {
    box(train, x, 0.17, 0, 0.54, 0.26, 0.4, shoe)
    box(train, x, 0.2, 0.2, 0.44, 0.09, 0.02, trousers)
    box(train, x, 0.09, 0.202, 0.54, 0.05, 0.02, jacket)
    box(train, x, 0.32, 0, 0.5, 0.05, 0.34, trousers)
  }
  box(train, 0.9, 0.13, 0, 0.16, 0.19, 0.36, shoe)
  const marker = joint(mesh, 0, 0, 0.2) // an arrow: this requirement now
  for (const [w, y] of [[0.2, 0.62], [0.2, 0.44], [0.62, 0.28], [0.42, 0.14], [0.2, 0]]) box(marker, 0, y, 0, w, y > 0.4 ? 0.19 : 0.15, 0.2, STAGE.gold)

  const who = { place: '', x: 0, y: 0, z: 0, size: 0, t: 1, from: 0, to: 0, turn: 0, now: [...POSE.stand] }
  const rail = { x: 0, size: 0 }, mark = { x: 0, size: 0 }
  const where = () => [who.x, who.y, who.size, who.t, rail.x, rail.size, mark.x, mark.size, ...who.now].join()

  /** puts them where the section that shows now wants them; true while one of them moves */
  function moveProps(dt: number, now: number, shot: Shot, breathing: boolean) {
    const k = (speed: number) => (still ? 1 : 1 - exp(-dt * speed)), before = where()
    const to = student(shot.scene, big), id = shot.scene.name + (shot.scene.name === 'wake' && shot.scene.state.at > 3 ? ' up' : '')
    if (id !== who.place) { // another place: shrink away here, grow there
      who.size = mix(who.size, 0, k(16))
      if (who.size < 0.03) {
        who.place = id
        if (to) Object.assign(who, { x: to.x, y: to.y, z: to.z, from: to.x, to: to.x, turn: to.turn, t: 1, now: [...POSE[to.pose]] })
      }
    } else if (to) {
      who.size = mix(who.size, to.size, k(9))
      if (abs(to.x - who.to) > 0.01) Object.assign(who, { from: who.x, to: to.x, t: still ? 1 : 0 })
      who.t = min(1, who.t + dt / 0.44)
      who.x = mix(who.from, who.to, ease(who.t))
      who.y = to.y + (who.t < 1 ? sin(PI * who.t) * 0.62 : 0)
      const pose = POSE[who.t < 0.86 ? 'hop' : to.pose]
      who.now = who.now.map((v, j) => near(mix(v, pose[j], k(15)), pose[j], 0.004))
    }
    who.size = near(who.size, to?.size ?? 0, 0.004)
    const [left, right, forward, legLeft, legRight, down, lying] = who.now
    body.visible = who.size > 0.02
    body.position.set(who.x, who.y, who.z)
    body.scale.set(who.size, who.size * (breathing ? 1 + 0.012 * sin(now * 1.6) : 1), who.size)
    body.rotation.set(0, who.turn, (lying * PI) / 2)
    arms[0].rotation.set(forward, 0, -left)
    arms[1].rotation.set(forward, 0, right)
    legs[0].rotation.x = legLeft
    legs[1].rotation.x = legRight
    head.rotation.x = down
    bag.visible = lying < 0.5

    const line = shot.scene.name === 'cities', stop = shot.scene.name === 'cities' ? cityX(shot.scene.state.lit) : rail.x
    rail.size = near(mix(rail.size, +line, k(9)), +line)
    rail.x = near(mix(rail.x, stop, k(3.4)), stop)
    train.visible = rail.size > 0.02
    train.position.x = rail.x
    train.scale.setScalar(max(rail.size, 0.001))
    const shown = +(shot.scene.name === 'long' && shot.mark >= 0)
    const above = shot.scene.name === 'long' && shown ? (shot.mark + 0.5 - shot.scene.state.kinds.length / 2) * PITCH : mark.x
    mark.size = near(mix(mark.size, shown, k(9)), shown)
    mark.x = near(mix(mark.x, above, k(8)), above)
    marker.visible = mark.size > 0.02
    marker.position.set(mark.x, 0.86, 0.2)
    marker.scale.setScalar(max(mark.size, 0.001))
    return before !== where()
  }

  /* ---------- the blocks ---------- */
  const cache = new Map<string, Built>()
  function built({ scene: s, dark }: Shot): Built {
    const key = s.name + dark + JSON.stringify(s.state), kept = cache.get(key)
    if (kept) return kept
    const [view, fillIn] = layout(s, big, dark)
    const L: Built = { view: { floor: FLOOR, ...view }, P: new Float32Array(N * 3), Q: new Float32Array(N * 4), S: new Float32Array(N * 3), C: new Float32Array(N * 3), floats: new Map() }
    for (let i = 0; i < N; i++) { // blocks a layout does not use shrink away around it
      const a = hash(i) * 2 * PI, r = 3 + hash(i + 9) * 2
      L.P.set([cos(a) * r, hash(i + 5) * 3 - 1.5, sin(a) * r], i * 3)
      L.Q.set(LEVEL, i * 4)
      L.C.set(W, i * 3)
    }
    fillIn((i, x, y, z, w, h, d, colour = W, turn = LEVEL) => {
      if (i >= N) return
      L.P.set([x, y, z], i * 3)
      L.S.set([w, h, d], i * 3)
      L.C.set(colour, i * 3)
      L.Q.set(turn, i * 4)
    }, (i, phase) => L.floats.set(i, phase))
    if (cache.size > 60) cache.clear()
    cache.set(key, L)
    return L
  }

  let w = 1, h = 1, dpr = min(devicePixelRatio, 1.5), started = false, moving = true, last = '', average = 0, seen = 0
  const P = new Float32Array(N * 3), Q = new Float32Array(N * 4), S = new Float32Array(N * 3), C = new Float32Array(N * 3)
  const per = (of: (i: number) => number, n = N) => Float32Array.from({ length: n }, (_, i) => of(i))
  const speed = per((i) => 3.4 + hash(i + 50) * 3.6), late = per((i) => hash(i + 3)), astray = per((i) => hash(i + 60) - 0.5, N * 3)
  const M = mesh.instanceMatrix.array, colours = mesh.instanceColor.array

  function resize() {
    w = canvas.clientWidth || innerWidth
    h = canvas.clientHeight || innerHeight
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    last = ''
  }

  const aim = ({ view }: Built, { rect: r, p }: Shot) => ({
    x: r.left + r.width / 2 - w / 2, y: r.top + r.height / 2 - h / 2, scale: min(r.width / view.w, r.height / view.h),
    yaw: mix(view.yaw[0], view.yaw[1], p), elev: view.elev, cy: view.cy, floor: view.floor,
    fx: view.travel ? mix(view.travel[0], view.travel[1], p) : view.fx ?? 0,
  })
  type Aim = ReturnType<typeof aim>
  let cam: Aim | null = null
  let look = 0

  function frame(now: number, dt: number, { a, b, t, pointer }: Frame) {
    const A = built(a), B = built(b), T = still ? +(t > 0.5) : t, e = ease(T)
    const from = aim(A, a), to = aim(B, b)
    cam ??= { ...from }
    for (const k of Object.keys(from) as (keyof Aim)[]) cam[k] = mix(cam[k], mix(from[k], to[k], e), k === 'fx' && !still ? 1 - exp(-dt * 7) : 1)
    look = mix(look, still || b.scene.name === 'cities' ? 0 : pointer * 0.07, 1 - exp(-dt * 4))
    const dark = mix(+a.dark, +b.dark, e)
    const alive = !still && b.scene.name === 'wake' && b.scene.state.at < 4 && !b.scene.state.stop // the only scene that moves by itself: the server is loading
    const props = moveProps(dt, now, T < 0.5 ? a : b, alive)
    const sign = [a.scene.name, b.scene.name, A === B ? 0 : T.toFixed(4), ...Object.values(cam).map((v) => v.toFixed(3)), look.toFixed(4), dark.toFixed(3), JSON.stringify([a.scene.state, b.scene.state])].join()
    if (sign === last && !moving && !alive && !props) return false
    last = sign

    if (dt < 0.1 && ++seen > 40) { // a weak graphics chip gets fewer pixels first, then no shadows
      average = mix(average, dt, 0.04)
      if (seen > 110 && average > 0.026) {
        seen = average = 0
        if (dpr > 1) {
          dpr = 1
          resize()
        } else if (renderer.shadowMap.enabled) {
          renderer.shadowMap.enabled = sun.castShadow = false
          for (const m of [paint, ...materials.values()]) m.needsUpdate = true
        }
      }
    }

    group.rotation.y = cam.yaw + look
    mesh.position.x = -cam.fx
    ground.position.y = cam.floor - 0.01
    shade.opacity = mix(0.2, 0.55, dark)
    sun.intensity = mix(2.4, 2.1, dark)
    sky.intensity = mix(1.7, 1.05, dark)
    camera.position.set(0, cam.cy + 13 * sin(cam.elev), 13 * cos(cam.elev))
    camera.lookAt(0, cam.cy, 0)
    camera.zoom = cam.scale / (h / (2 * 13 * Math.tan((14 * PI) / 180)))
    camera.setViewOffset(w, h, -cam.x, -cam.y, w, h) // also updates the projection

    let far = 0
    for (let i = 0; i < N; i++) {
      const i3 = i * 3, i4 = i * 4, o = i * 16
      const tt = still ? T : ease(clamp(T * 1.7 - late[i] * 0.7)), stray = A === B || still ? 0 : sin(PI * tt) * 1.1
      const k = still || !started ? 1 : 1 - exp(-dt * speed[i]), phase = alive ? B.floats.get(i) : undefined
      for (let j = i3; j < i3 + 3; j++) {
        const lift = phase !== undefined && j === i3 + 1 ? 0.07 * sin(now * 1.3 + phase * 1.9) : 0 // the dream floats
        const dp = mix(A.P[j], B.P[j], tt) + astray[j] * stray + lift - P[j], ds = mix(A.S[j], B.S[j], tt) - S[j], dc = mix(A.C[j], B.C[j], tt) - C[j]
        P[j] += dp * k
        S[j] += ds * k
        C[j] += dc * k
        if (S[j] < 0.006 && ds <= 0) S[j] = 0 // no specks
        far = max(far, abs(ds), abs(dc), S[i3] > 0.01 ? abs(dp) : 0)
        colours[j] = C[j]
      }
      const f = tt > 0.5 ? B.Q : A.Q
      const side = Q[i4] * f[i4] + Q[i4 + 1] * f[i4 + 1] + Q[i4 + 2] * f[i4 + 2] + Q[i4 + 3] * f[i4 + 3] < 0 ? -1 : 1
      let length = 0
      for (let j = i4; j < i4 + 4; j++) {
        Q[j] += (f[j] * side - Q[j]) * k
        length += Q[j] ** 2
      }
      length = 1 / Math.sqrt(length || 1)
      for (let j = i4; j < i4 + 4; j++) Q[j] *= length
      const x = Q[i4], y = Q[i4 + 1], z = Q[i4 + 2], q = Q[i4 + 3], sx = S[i3], sy = S[i3 + 1], sz = S[i3 + 2]
      M[o] = (1 - 2 * (y * y + z * z)) * sx
      M[o + 1] = 2 * (x * y + z * q) * sx
      M[o + 2] = 2 * (x * z - y * q) * sx
      M[o + 4] = 2 * (x * y - z * q) * sy
      M[o + 5] = (1 - 2 * (x * x + z * z)) * sy
      M[o + 6] = 2 * (y * z + x * q) * sy
      M[o + 8] = 2 * (x * z + y * q) * sz
      M[o + 9] = 2 * (y * z - x * q) * sz
      M[o + 10] = (1 - 2 * (x * x + y * y)) * sz
      M[o + 12] = P[i3]
      M[o + 13] = P[i3 + 1]
      M[o + 14] = P[i3 + 2]
      M[o + 15] = 1
    }
    started = true
    moving = far > 0.004
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
    renderer.render(scene, camera)
    return true // the next frame finds out whether anything still moves
  }

  resize()
  return {
    frame,
    resize,
    dispose() {
      mesh.dispose()
      cube.dispose()
      ground.geometry.dispose()
      for (const m of [paint, shade, ...materials.values()]) m.dispose()
      sun.shadow.dispose()
      renderer.dispose()
      if (!context.isContextLost()) renderer.forceContextLoss() // browsers allow only a few at a time
    },
    get memory() {
      return { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }
    },
  }
}
