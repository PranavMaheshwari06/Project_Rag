// The scale model: the student stands on the near bank, the universities on the far bank, and every published requirement is
// a plank of the bridge between. Everything is generated here: no models, no pictures. Drawing stops when nothing changes.
// Loaded only through Scene.tsx, after the page.
import * as T from 'three'
import type { Kind } from '../ui/icons'
import { Averager } from './average'
import { approach, gate, plankMaterial, plankShape, ropes, sign } from './bridge'
import { building } from './buildings'
import { BANK_X, deckY, FLOOR, GAP, L, LIGHT, MAX_BRIDGES, MAX_PLANKS, MAX_RATIO, SAMPLES, slope, VIEW, WALK, X0, type ViewName } from './config'
import { breather, clamp, freeMaterial, freeTree, lerp, materials, reseed, smooth, type Materials } from './kit'
import { arrive, begin, steer, target, type Lane } from './route'
import { pose, student } from './student'
import { land } from './terrain'

const { PI, sin, cos, min, max, abs, floor, sqrt, hypot, atan2, exp } = Math

/** One programme. `planks` go from the student's side to the gate; none at all is a programme without results yet. */
export interface Bridge {
  slug: string
  university: string
  sign: readonly [string, string]
  planks: readonly { id: string; kind: Kind }[]
}
export interface State {
  bridges: readonly Bridge[]
  /** slug of the bridge the student goes to; without it they visit every bridge twice */
  selected?: string
  /** id of a plank of that bridge: it is lifted and the camera goes there */
  plank?: string
  view: ViewName
  night: boolean
  /** no movement: the scene is one picture */
  still: boolean
  onPick?: (slug: string, plank?: string) => void
}
export interface World {
  update(state: State): void
  start(): Promise<void>
  turn(by: number): void
  dispose(): void
  /** shapes and textures that three.js holds on the graphics card */
  readonly memory: { geometries: number; textures: number }
}

interface Plank { id: string; kind: Kind; index: number; x: number; to: number; y: number; vy: number; lift: number; holder: T.Group }
interface Row extends Lane {
  slug: string
  look: string // see lookOf
  toZ: number
  group: T.Group
  face: T.MeshStandardMaterial
  planks: Map<string, Plank>
  shapes: Map<Kind, T.BufferGeometry>
}

/** what there is room for */
const fit = (bridges: readonly Bridge[]) => bridges.slice(0, MAX_BRIDGES).map((b) => ({ ...b, planks: b.planks.slice(0, MAX_PLANKS) }))

/** Chrome draws in software when there is no graphics card, even when asked not to: correct, but far too slow. */
function inSoftware(context: WebGL2RenderingContext): boolean {
  const info = context.getExtension('WEBGL_debug_renderer_info')
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER)))
}

interface Hooks { onFirstFrame: () => void; onFail: (reason: unknown) => void }

let last: Promise<unknown> = Promise.resolve()
/** Builds the scene in small steps. One after another, because they share the seeded chance of kit.ts. */
export function createWorld(canvas: HTMLCanvasElement, first: State, hooks: Hooks, signal: AbortSignal): Promise<World> {
  const made = last.then(() => build(canvas, first, hooks, signal))
  last = made.then(() => {}, () => {}) // only the order: it must not hold the scene in memory
  return made
}

async function build(canvas: HTMLCanvasElement, first: State, hooks: Hooks, signal: AbortSignal): Promise<World> {
  if (signal.aborted) throw new Error('no longer wanted')
  // asked for here, not by three.js: a device without it, or with slow software drawing, gets no error in its console
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true })
  if (!context) throw new Error('no fast WebGL 2')
  if (inSoftware(context)) {
    context.getExtension('WEBGL_lose_context')?.loseContext()
    throw new Error('no graphics card')
  }
  const gl = new T.WebGLRenderer({ canvas, context })
  let broken = false
  gl.debug.onShaderError = () => { broken = true }
  gl.shadowMap.enabled = true
  gl.shadowMap.type = T.PCFShadowMap
  gl.setClearColor(0, 0)
  gl.autoClear = false

  /* ---------- the model ---------- */
  const breathe = breather(signal)
  const lose = () => {
    gl.dispose()
    if (!context.isContextLost()) gl.forceContextLoss() // browsers allow only a few at a time
  }
  let M: Materials, ground: T.Group
  try {
    reseed()
    M = await materials(breathe)
    ground = await land(M, breathe)
  } catch (error) {
    lose() // nothing has reached the graphics card yet
    throw error
  }
  const shared = new Set<T.Material>(Object.values(M).flat())
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(24, 1, 1, 160), picture = new Averager(gl)
  scene.add(ground)
  const table = new T.Mesh(new T.PlaneGeometry(90, 90), new T.ShadowMaterial({ color: LIGHT.shadow })) // takes the shadow the model casts on the page
  table.rotation.x = -PI / 2
  table.position.y = FLOOR - 0.6
  table.receiveShadow = true
  const hero = student(M)
  hero.group.scale.setScalar(1.4)
  scene.add(table, hero.group)

  const sun = new T.DirectionalLight(), dome = new T.DirectionalLight(), fill = new T.HemisphereLight()
  for (const [light, size] of [[sun, 2048], [dome, 1024]] as const) {
    light.castShadow = true
    light.shadow.mapSize.set(size, size)
    Object.assign(light.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 70 })
    light.shadow.bias = -0.0006
    light.shadow.normalBias = 0.035
    scene.add(light, light.target)
  }
  // one lantern at each gate, two at the student's bank
  const lanterns = Array.from({ length: 7 }, () => new T.PointLight(LIGHT.lantern, 0, 7, 1.6))
  scene.add(fill, ...lanterns)

  /* ---------- state ---------- */
  let now: State = { bridges: [], view: 'home', night: false, still: false }
  let built = '' // the bridges on screen, to see whether they changed
  let rows: Row[] = [], sel = 0
  const walk = { ...begin(), x: BANK_X, z: 0, yaw: 0, step: 0, amount: 0 }
  let pause = 0
  const mood = () => (now.night ? LIGHT.night : LIGHT.day)

  /* ---------- drawing: only while something changes, and only when it can be seen ---------- */
  let frame = 0, before = 0, taken = 0, shown = false, inView = true, ready = false, started = false, dead = false
  const canDraw = () => ready && inView && !document.hidden && !dead
  function wake() {
    taken = 0
    if (frame || !canDraw()) return
    before = performance.now()
    frame = requestAnimationFrame(tick)
  }
  function fail(reason: unknown) {
    if (!dead) hooks.onFail(reason)
  }
  function tick(time: number) {
    frame = 0
    if (!canDraw()) return
    try {
      draw(time)
    } catch (error) {
      fail(error)
    }
  }
  function draw(time: number) {
    const dt = min(0.04, (time - before) / 1000 || 0.016)
    before = time
    if (step(dt)) taken = 0
    if (taken === 0) {
      picture.move((target) => shoot(target, null))
      picture.show(mood().exposure)
      taken = 1
    } else {
      for (let i = now.still ? 4 : 1; i && taken <= SAMPLES; i--, taken++) picture.add((target) => shoot(target, taken - 1), taken)
      picture.show(mood().exposure, smooth(5, 22, taken))
    }
    if (broken) throw new Error('a shader failed')
    if (!shown) {
      shown = true
      hooks.onFirstFrame()
    }
    const settled = taken > SAMPLES
    canvas.dataset.settled = String(settled) // read by e2e/scene.spec.ts
    if (!settled) frame = requestAnimationFrame(tick)
  }

  /* ---------- shaders: built in the background; drawing waits for them ---------- */
  const compiling = new Set<Promise<unknown>>()
  let drawn = new WeakSet<T.Material>()
  async function compile() {
    ready = false
    gl.setRenderTarget(picture.live)
    const job = gl.compileAsync(scene, camera).then(warmUp)
    compiling.add(job)
    await job
    compiling.delete(job)
    ready = compiling.size === 0
    wake()
  }
  /** Graphics drivers finish a shader when it is first drawn, which can take long. So each new material is drawn once on its
   * own, out of sight, and the page gets a turn in between. */
  async function warmUp() {
    const fresh = new Map<T.Material, T.Mesh>(), meshes: T.Mesh[] = []
    scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      meshes.push(o)
      const material = o.material as T.Material
      if (!drawn.has(material)) fresh.set(material, o)
    })
    const pauseNow = breather(signal, 4)
    for (const [material, mesh] of fresh) {
      if (dead || !picture.live) return
      for (const m of meshes) m.visible = m === mesh
      mesh.frustumCulled = false
      aim()
      shoot(picture.live, null)
      mesh.frustumCulled = true
      for (const m of meshes) m.visible = true
      drawn.add(material)
      await pauseNow()
    }
  }
  const recompile = () => { if (started) compile().catch(fail) }
  /** three.js looks at a material until its shader is built and breaks if it was freed before */
  const whenBuilt = (free: () => void) => void Promise.allSettled([...compiling]).then(free)

  /* ---------- light ---------- */
  const skies = new Map<object, T.WebGLRenderTarget>()
  /** what glass and water reflect: a soft sky with a bright window */
  function sky(from: (typeof LIGHT)['day' | 'night']['sky']): T.Texture {
    const known = skies.get(from)
    if (known) return known.texture
    const ball = new T.SphereGeometry(20, 32, 16), p = ball.attributes.position, colours: number[] = []
    const [top, mid, low] = [from.top, from.mid, from.low].map((c) => new T.Color(c))
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / 20
      colours.push(...mid.clone().lerp(y > 0 ? top : low, y > 0 ? sqrt(y) : min(1, -y * 3)).toArray())
    }
    ball.setAttribute('color', new T.Float32BufferAttribute(colours, 3))
    const pane = new T.Mesh(new T.PlaneGeometry(12, 9), new T.MeshBasicMaterial({ color: new T.Color(LIGHT.window).multiplyScalar(from.window) }))
    pane.position.set(-6, 12, 12)
    pane.lookAt(0, 0, 0)
    const room = new T.Scene().add(new T.Mesh(ball, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })), pane)
    const maker = new T.PMREMGenerator(gl), made = maker.fromScene(room, 0.03)
    maker.dispose()
    freeTree(room, shared)
    skies.set(from, made)
    return made.texture
  }
  function light() {
    const m = mood()
    scene.environment = sky(m.sky)
    scene.environmentIntensity = m.reflections
    sun.color.set(m.sun.color)
    dome.color.set(m.dome.color)
    fill.color.set(m.fill.color)
    fill.groundColor.set(m.fill.ground)
    table.material.opacity = m.shadowOpacity
    M.glass.emissiveIntensity = m.glow.glass
    M.lamp.emissiveIntensity = m.glow.lamp
    M.ask.emissiveIntensity = m.glow.ask
    for (const row of rows) row.face.emissiveIntensity = m.glow.sign
    lanterns.forEach((l, i) => {
      const near = i > 4, row = rows[near ? (i - 5) * (rows.length - 1) : i]
      l.visible = now.night
      l.intensity = row ? (near ? 9 : 7) : 0
      l.distance = near ? 11 : 7
      l.position.set(near ? -6 : 5.2, near ? 2.3 : 1.75, (row ? row.toZ * (near ? 0.55 : 1) : 0) + (near ? -0.6 : 0.2))
    })
  }

  /* ---------- bridges ---------- */
  /** what the ropes, the house and the sign are built from */
  const lookOf = ({ university, sign, planks }: Bridge) => JSON.stringify([university, sign, planks.length])
  function buildRow(bridge: Bridge): Row {
    const { slug, university, sign: text, planks } = bridge
    const n = planks.length, group = new T.Group(), house = building(M, university), board = sign(M, text)
    house.position.set(7.25, 0.02, 0)
    board.group.position.set(5.8, 1.95, 1.15)
    board.group.rotation.y = 0.5
    group.add(ropes(M, n || 8), house, board.group, gate(M), approach(M))
    group.userData.slug = slug
    scene.add(group)
    return { slug, look: lookOf(bridge), n, met: 0, w: L / (n || 1), z: 0, toZ: 0, group, face: board.face, planks: new Map(), shapes: new Map() }
  }
  function freeRow(row: Row) {
    scene.remove(row.group)
    whenBuilt(() => {
      freeTree(row.group, shared)
      row.shapes.forEach((shape) => shape.dispose())
    })
  }
  function lay(row: Row, plank: Plank) {
    let shape = row.shapes.get(plank.kind)
    if (!shape) row.shapes.set(plank.kind, (shape = plankShape(plank.kind, row.w * 0.86)))
    const mesh = new T.Mesh(shape, plankMaterial(M, plank.kind, plank.index))
    mesh.castShadow = plank.kind !== 'you'
    mesh.receiveShadow = true
    mesh.userData.plank = plank.id
    plank.holder.clear().add(mesh)
  }
  function setBridges(list: readonly Bridge[]) {
    const lie = now.still || now.view === 'home' // the first picture shows laid planks, and text stands over it
    const old = new Map(rows.map((row) => [row.slug, row])), here = rows[walk.lane]?.slug
    rows = list.map((bridge, i) => {
      const toZ = (i - (list.length - 1) / 2) * GAP
      let row = old.get(bridge.slug)
      if (row?.look === lookOf(bridge)) old.delete(bridge.slug)
      else {
        row = buildRow(bridge)
        row.z = toZ
      }
      row.toZ = toZ
      if (!started) row.z = toZ
      const gone = new Set(row.planks.keys())
      for (const [k, { id, kind }] of bridge.planks.entries()) {
        const to = X0 + (k + 0.5) * row.w
        let plank = row.planks.get(id)
        gone.delete(id)
        if (!plank) { // a new plank falls into its place, except on Home
          plank = { id, kind, index: k, x: to, to, y: lie ? 0 : 5 + k * 0.55 + i * 0.7, vy: 0, lift: 0, holder: new T.Group() }
          row.planks.set(id, plank)
          row.group.add(plank.holder)
          lay(row, plank)
        } else if (plank.kind !== kind) {
          plank.kind = kind
          if (!lie) Object.assign(plank, { y: 3.4, vy: 0 })
          lay(row, plank)
        }
        plank.to = to
      }
      for (const id of gone) {
        row.planks.get(id)?.holder.removeFromParent()
        row.planks.delete(id)
      }
      // the student walks on planks that are laid without a gap
      const gap = bridge.planks.findIndex((p) => p.kind !== 'meets')
      row.met = gap < 0 ? row.n : gap
      return row
    })
    old.forEach(freeRow)
    const at = rows.findIndex((row) => row.slug === here)
    if (at >= 0) walk.lane = at
    return at >= 0
  }

  /* ---------- the student ---------- */
  const plan = () => ({ tour: !now.still && !rows.some((row) => row.slug === now.selected), sel })
  /** something changed: check where the student should go now */
  function go() {
    clearTimeout(pause)
    pause = 0
    if (now.still) {
      Object.assign(walk, { phase: 'stand', lane: sel, yaw: 0, amount: 0 })
      Object.assign(walk, target(walk, rows))
    } else Object.assign(walk, steer(walk, plan()))
  }
  /** moves the student for dt seconds; true while they walk or turn */
  function stroll(dt: number): boolean {
    const row = rows[walk.lane], to = target(walk, rows)
    if (row && walk.phase !== 'along') walk.z = row.z // on a bridge the student moves with it
    const dx = to.x - walk.x, dz = walk.phase === 'along' ? to.z - walk.z : 0, d = hypot(dx, dz), arrived = d < 0.02
    const want = !arrived ? atan2(-dz, dx) : walk.phase === 'stand' || !row ? 0 : walk.yaw
    const turn = atan2(sin(want - walk.yaw), cos(want - walk.yaw))
    walk.yaw += turn * (1 - exp(-dt * 9))
    const speed = arrived ? 0 : WALK.speed * min(1, 0.18 + d * 1.5) * max(0, cos(turn))
    if (!arrived) {
      const m = min(speed * dt, d)
      walk.x += (dx / d) * m
      walk.z += (dz / d) * m
      walk.step += m * WALK.stride
    }
    walk.amount = lerp(walk.amount, arrived ? 0 : min(1, speed / WALK.speed + 0.15), 1 - exp(-dt * 10))
    if (arrived && row) {
      if (walk.phase !== 'stand') Object.assign(walk, arrive(walk, rows, plan()))
      else if (!pause && arrive(walk, rows, plan()) !== walk)
        pause = window.setTimeout(() => {
          pause = 0
          Object.assign(walk, arrive(walk, rows, plan()))
          wake()
        }, WALK.pause)
    }
    return !arrived || (walk.phase !== 'stand' && !!row) || abs(turn) > 0.01 || walk.amount > 0.01
  }

  /* ---------- camera ---------- */
  const orbit = { a: 0, e: 0, toA: 0, toE: 0 } // how far the visitor has turned the model
  const eye = { at: new T.Vector3(), dir: new T.Vector3(), d: 30 }, goal = { at: new T.Vector3(), dir: new T.Vector3(), d: 30 }
  let size = { w: 0, h: 0 }, jump = true // jump: go to the next view at once
  function aim() {
    const a = size.w / size.h || 1, row = rows[sel], z = row?.toZ ?? 0, plank = now.plank === undefined ? undefined : row?.planks.get(now.plank)
    const shot = VIEW[plank ? 'plank' : now.view](a, z, plank?.to ?? 0), t = Math.tan((camera.fov * PI) / 360)
    goal.at.set(...shot.at)
    goal.dir.set(...shot.dir).normalize()
    goal.d = max(shot.w / (2 * t * a), shot.h / (2 * t))
    if (!jump && !now.still) return
    eye.at.copy(goal.at)
    eye.dir.copy(goal.dir)
    eye.d = goal.d
    jump = false
  }
  /** jx, jy: shift in pixels; lx, ly: shift of the lens, while the point looked at stays sharp */
  function place(jx = 0, jy = 0, lx = 0, ly = 0) {
    const s = new T.Spherical().setFromVector3(eye.dir)
    s.theta += orbit.a
    s.phi = clamp(s.phi + orbit.e, 0.25, 1.42)
    const d = new T.Vector3().setFromSpherical(s), right = new T.Vector3(d.z, 0, -d.x).normalize(), up = new T.Vector3().crossVectors(d, right)
    camera.position.copy(eye.at).addScaledVector(d, eye.d).addScaledVector(right, lx).addScaledVector(up, ly)
    camera.lookAt(eye.at)
    camera.aspect = size.w / size.h || 1
    if (jx || jy) camera.setViewOffset(size.w, size.h, jx, jy, size.w, size.h)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
  }
  /** draws the scene; `n` is the number of the picture in the average, null while something moves */
  function shoot(target: T.WebGLRenderTarget, n: number | null) {
    const m = mood(), far = 32, from = new T.Vector3(...m.sun.from).normalize()
    sun.intensity = m.sun.intensity
    if (n === null) {
      place()
      dome.position.set(4, 30, 3)
      dome.intensity = m.dome.intensity * 0.42
      fill.intensity = m.fill.intensity + m.dome.intensity * 0.5
    } else {
      const h = (base: number) => halton(n + 1, base)
      const lens = sqrt(h(5)) * eye.d * (now.plank === undefined ? 0.0042 : 0.0055), side = h(7) * 2 * PI
      place(h(2) - 0.5, h(3) - 0.5, lens * cos(side), lens * sin(side))
      from.add(new T.Vector3(h(3) - 0.5, h(5) - 0.5, h(7) - 0.5).multiplyScalar(0.06))
      const a = h(2) * 2 * PI, r = sqrt(h(3)) * 0.97
      dome.position.set(r * cos(a), sqrt(1 - r * r), r * sin(a)).multiplyScalar(far)
      dome.intensity = m.dome.intensity
      fill.intensity = m.fill.intensity
    }
    sun.position.copy(from.normalize()).multiplyScalar(far)
    gl.setRenderTarget(target)
    gl.clear()
    gl.render(scene, camera)
  }

  /* ---------- one step of all movement; true while something still moves ---------- */
  function step(dt: number): boolean {
    let moving = false
    const { still } = now
    /** eases a value towards its goal */
    const ease = (from: number, to: number, speed: number, close: number) => {
      if (abs(from - to) > close) moving = true
      return still ? to : lerp(from, to, 1 - exp(-dt * speed))
    }
    aim()
    for (const k of ['at', 'dir'] as const) {
      if (eye[k].distanceTo(goal[k]) > 0.004) moving = true
      eye[k].lerp(goal[k], 1 - exp(-dt * 3.6))
    }
    eye.dir.normalize()
    eye.d = ease(eye.d, goal.d, 3.6, 0.02)
    orbit.a = ease(orbit.a, orbit.toA, 12, 0.001)
    orbit.e = ease(orbit.e, orbit.toE, 12, 0.001)
    rows.forEach((row, i) => {
      row.group.position.z = row.z = ease(row.z, row.toZ, 3.6, 0.005)
      for (const p of row.planks.values()) {
        if (still) p.y = p.vy = 0
        else if (p.y > 0 || p.vy) { // falls, and bounces a little
          p.vy -= 26 * dt
          p.y += p.vy * dt
          if (p.y <= 0) {
            p.y = 0
            p.vy = p.vy < -1.6 ? -p.vy * 0.26 : 0
          }
          moving = true
        }
        p.x = ease(p.x, p.to, 7, 0.004)
        p.lift = ease(p.lift, i === sel && now.plank === p.id ? 1 : 0, 9, 0.004)
        p.holder.position.set(p.x, deckY(p.x) + p.y + p.lift * 0.42, 0)
        p.holder.rotation.z = slope(p.x)
        if (p.kind === 'not_met') { // hangs from one rope
          const a = -1.22 + p.lift * 0.75, [mesh] = p.holder.children
          mesh.position.set(0, sin(a) * 0.8 - 0.03, 0.74 - cos(a) * 0.8)
          mesh.rotation.set(-a, 0, 0.05)
        }
      }
    })
    if (still) Object.assign(walk, target(walk, rows))
    else if (stroll(dt)) moving = true
    const up = pose(hero, walk.step, walk.amount < 0.01 ? 0 : walk.amount)
    const ground = abs(walk.x) < L / 2 ? deckY(walk.x) + 0.065 : lerp(0.11, 0.05, clamp((-walk.x - 6.2) * 2))
    hero.group.rotation.y = walk.yaw
    hero.group.position.set(walk.x, up + ground, walk.z - 0.12)
    return moving && !still
  }

  /* ---------- the page around it ---------- */
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h || (w === size.w && h === size.h)) return
    size = { w, h }
    const ratio = min(devicePixelRatio || 1, w < 700 ? MAX_RATIO.narrow : MAX_RATIO.wide)
    gl.setPixelRatio(ratio)
    gl.setSize(w, h, false)
    picture.resize(floor(w * ratio), floor(h * ratio))
    jump = true
    wake()
  }
  const sized = new ResizeObserver(resize)
  sized.observe(canvas)
  const seen = new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1].isIntersecting
    wake()
  })
  seen.observe(canvas)

  // a drag turns the model, a click picks a plank or a bridge
  const events = new AbortController(), listen = { signal: events.signal }
  let drag: { x: number; y: number; a: number; e: number; moved: boolean } | null = null
  const ray = new T.Raycaster(), mouse = new T.Vector2()
  function hit(e: PointerEvent): { slug: string; plank?: string } | null {
    const box = canvas.getBoundingClientRect()
    mouse.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2)
    place()
    camera.updateMatrixWorld()
    ray.setFromCamera(mouse, camera)
    const [first] = ray.intersectObjects(rows.map((row) => row.group), true)
    if (!first) return null
    let o: T.Object3D | null = first.object
    while (o && !o.userData.slug) o = o.parent
    return o && { slug: o.userData.slug, plank: first.object.userData.plank }
  }
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, a: orbit.toA, e: orbit.toE, moved: false }
  }, listen)
  window.addEventListener('pointermove', (e) => {
    if (!drag) {
      if (e.target === canvas) canvas.style.cursor = now.onPick && hit(e) ? 'pointer' : 'grab'
      return
    }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y
    if (abs(dx) + abs(dy) > 5) drag.moved = true
    if (!drag.moved) return
    orbit.toA = clamp(drag.a - dx * 0.006, -0.9, 0.9)
    orbit.toE = clamp(drag.e - dy * 0.004, -0.35, 0.3)
    canvas.style.cursor = 'grabbing'
    wake()
  }, listen)
  window.addEventListener('pointerup', (e) => {
    const picked = drag && !drag.moved && e.target === canvas && now.onPick && hit(e)
    drag = null
    if (picked) now.onPick?.(picked.slug, picked.plank)
  }, listen)
  window.addEventListener('pointercancel', () => { drag = null }, listen)
  document.addEventListener('visibilitychange', wake, listen)
  canvas.addEventListener('webglcontextlost', () => fail('the graphics context was lost'), listen)

  function dispose() {
    if (dead) return
    dead = true
    cancelAnimationFrame(frame)
    clearTimeout(pause)
    events.abort()
    sized.disconnect()
    seen.disconnect()
    whenBuilt(() => {
      freeTree(scene, shared)
      rows.forEach((row) => row.shapes.forEach((shape) => shape.dispose()))
      shared.forEach(freeMaterial)
      skies.forEach((s) => s.dispose())
      picture.dispose()
      lose()
    })
  }

  /* ---------- the first bridges, one step each; update() then finds them ready ---------- */
  try {
    for (const bridge of fit(first.bridges)) {
      rows.push(buildRow(bridge))
      await breathe()
    }
  } catch (error) {
    dispose()
    throw error
  }

  return {
    update(next) {
      if (dead) return
      const was = now, key = JSON.stringify(next.bridges), changed = key !== built
      const looksElsewhere = was.selected !== next.selected || was.view !== next.view || was.plank !== next.plank
      now = next
      if (!changed && !looksElsewhere && was.night === next.night && was.still === next.still) return
      built = key
      const stays = changed ? setBridges(fit(next.bridges)) : true
      const chosen = rows.findIndex((row) => row.slug === next.selected)
      sel = chosen < 0 ? max(0, rows.length - 1) : chosen
      if (!stays) Object.assign(walk, begin(sel), { x: BANK_X, z: rows[sel]?.toZ ?? 0, yaw: 0, amount: 0 }) // starts again on the bank
      if (looksElsewhere) {
        walk.visits = 0
        orbit.toA = orbit.toE = 0
      }
      light()
      go()
      if (was.night !== next.night) drawn = new WeakSet() // the lanterns change every shader
      if (changed || was.night !== next.night) recompile()
      else wake()
    },
    async start() {
      if (context.isContextLost()) throw new Error('the graphics context was lost')
      resize()
      started = true
      await compile()
    },
    turn(by) {
      orbit.toA = clamp(orbit.toA + by, -0.9, 0.9)
      wake()
    },
    dispose,
    get memory() {
      const { geometries, textures } = gl.info.memory
      return { geometries, textures }
    },
  }
}

/** evenly spread numbers from 0 to 1 */
function halton(i: number, base: number): number {
  let r = 0
  for (let f = 1 / base; i; i = floor(i / base), f /= base) r += f * (i % base)
  return r
}
