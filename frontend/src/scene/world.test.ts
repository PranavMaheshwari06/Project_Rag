// The real world.ts on a graphics card that accepts everything and draws nothing. Pictures are compared by eye on /design
// and by e2e/scene.spec.ts on a machine with a graphics card.
import { Object3D, Scene } from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Kind } from '../ui/icons'
import { MAX_BRIDGES, MAX_PLANKS, SAMPLES } from './config'
import { createWorld, type Bridge, type State, type World } from './world'

const K: Record<string, Kind> = { m: 'meets', y: 'you', n: 'not_met', o: 'others' }
const bridge = (slug: string, planks: string): Bridge => ({ slug, university: 'KIT', sign: [slug, 'x'], planks: [...planks].map((k, i) => ({ id: `${i}`, kind: K[k] })) })
const state = (bridges: Bridge[], more: Partial<State> = {}): State => ({ bridges, view: 'home', night: false, still: false, ...more })

let lost = false, draws = 0, hidden = false, webgl = true, card = 'ANGLE (Some Card)', onAsk = () => {}, onSign = () => {}
function fakeGl() {
  const answers: Record<string, unknown> = {
    getContextAttributes: () => ({ alpha: true }),
    getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: () => { lost = true } } : name === 'EXT_color_buffer_float' ? {} : null),
    getSupportedExtensions: () => [],
    getParameter: (k: string) => (k === 'RENDERER' ? card : k === 'VERSION' ? 'WebGL 2.0' : k === 'SCISSOR_BOX' || k === 'VIEWPORT' ? [0, 0, 1, 1] : 4096),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter: (_: unknown, k: string) => (k.startsWith('ACTIVE') ? 0 : true),
    getProgramInfoLog: () => '', getShaderInfoLog: () => '', getShaderParameter: () => true, getError: () => 0,
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    isContextLost: () => lost,
    drawArrays: () => { draws++ }, drawElements: () => { draws++ }, drawArraysInstanced: () => { draws++ }, drawElementsInstanced: () => { draws++ },
  }
  // a constant is its own name; every other call does nothing and returns a new object
  return new Proxy(answers, { get: (o, k: string) => o[k] ?? (/^[A-Z0-9_]+$/.test(k) ? k : () => ({})) })
}
const paint = new Proxy({} as Record<string, unknown>, {
  get: (o, k: string) => o[k] ?? { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), measureText: () => ({ width: 100 }), roundRect: () => onSign() }[k] ?? (() => {}),
})

const seen = new Set<(inView: boolean) => void>()
let worlds: World[] = []
beforeEach(() => {
  lost = hidden = false
  webgl = true
  card = 'ANGLE (Some Card)'
  onAsk = onSign = () => {}
  draws = 0
  worlds = []
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
    if (kind === '2d') return paint
    onAsk()
    return webgl ? fakeGl() : null
  }) as never)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class {
    tell: (inView: boolean) => void
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { this.tell = (isIntersecting) => callback([{ isIntersecting }]) }
    observe() { seen.add(this.tell) }
    disconnect() { seen.delete(this.tell) }
  })
})
afterEach(async () => {
  worlds.forEach((w) => w.dispose())
  await vi.runAllTimersAsync()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function open(first: State) {
  const canvas = document.createElement('canvas'), hooks = { onFirstFrame: vi.fn(), onFail: vi.fn() }, leave = new AbortController()
  const making = createWorld(canvas, first, hooks, leave.signal)
  making.catch(() => {})
  await vi.advanceTimersByTimeAsync(500)
  const world = await making
  worlds.push(world)
  world.update(first)
  void world.start()
  await vi.advanceTimersByTimeAsync(1000)
  return { canvas, hooks, world }
}
/** draw calls during half a second */
async function drawing() {
  const from = draws
  await vi.advanceTimersByTimeAsync(500)
  return draws - from
}

it.each([['home', false], ['lane', true]] as const)('new planks on the view "%s" fall into place: %s', async (view, fall) => {
  const added = vi.spyOn(Object3D.prototype, 'add')
  const { world } = await open(state([bridge('a', 'mm')], { view }))
  world.update(state([bridge('b', 'mmm')], { view }))
  let highest = -9
  for (let i = 0; i < 20; i++) {
    await vi.advanceTimersByTimeAsync(20)
    const scene = added.mock.contexts.find((o) => o instanceof Scene && o.children.length > 5) as Scene
    scene.traverse((o) => { if (o.userData.plank) highest = Math.max(highest, o.parent!.position.y) })
  }
  expect(highest).toBeGreaterThan(-1)
  expect(highest > 1).toBe(fall)
})

describe('starting', () => {
  it('without fast WebGL 2 it says so, and logs nothing', async () => {
    webgl = false
    const log = vi.spyOn(console, 'error')
    await expect(createWorld(document.createElement('canvas'), state([]), { onFirstFrame() {}, onFail() {} }, new AbortController().signal)).rejects.toThrow('no fast WebGL 2')
    expect(log).not.toHaveBeenCalled()
  })

  it.each([['no bridge', []], ['a bridge without planks', [bridge('a', '')]], ['more bridges than there is room for', [...'abcdefg'].map((s) => bridge(s, 'mo'))]])(
    'draws %s', async (_, bridges) => {
      const { hooks } = await open(state(bridges))
      expect(hooks.onFirstFrame).toHaveBeenCalledTimes(1)
      expect(hooks.onFail).not.toHaveBeenCalled()
    })

  it.each(['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', 'llvmpipe (LLVM 15.0)', 'ANGLE (Microsoft Basic Render Driver)'])(
    'software drawing (%s) is refused and its context given back', async (name) => {
      card = name
      await expect(createWorld(document.createElement('canvas'), state([]), { onFirstFrame() {}, onFail() {} }, new AbortController().signal)).rejects.toThrow('no graphics card')
      expect(lost).toBe(true)
    })

  it.each([['the land', (leave: () => void) => { onAsk = leave }], ['the bridges', (leave: () => void) => { onSign = leave }]])(
    'a visitor who leaves while %s are being built stops it and the graphics context is given back', async (_, during) => {
      const leave = new AbortController()
      during(() => leave.abort())
      const making = createWorld(document.createElement('canvas'), state([bridge('a', 'mm')]), { onFirstFrame() {}, onFail() {} }, leave.signal)
      await expect(making).rejects.toThrow('no longer wanted')
      await vi.runAllTimersAsync()
      expect(lost).toBe(true)
    })

  it('a list that is far too long does not freeze the page', async () => {
    const { world } = await open(state([bridge('a', 'm'.repeat(5000))]))
    const { geometries } = world.memory
    world.update(state([bridge('a', 'm'.repeat(MAX_PLANKS))]))
    await vi.advanceTimersByTimeAsync(500)
    expect(world.memory.geometries).toBe(geometries)
  })
})

describe('drawing stops', () => {
  it('at rest: a still scene is averaged, then nothing more is drawn', async () => {
    const { canvas, world } = await open(state([bridge('a', 'mmy')], { still: true }))
    await vi.advanceTimersByTimeAsync(SAMPLES * 20)
    expect(canvas.dataset.settled).toBe('true')
    expect(await drawing()).toBe(0)
    // the page around it renders again with the same bridges and a new function: nothing starts over
    world.update(state([bridge('a', 'mmy')], { still: true, onPick: () => {} }))
    expect(await drawing()).toBe(0)
    world.update(state([bridge('a', 'mmm')], { still: true }))
    expect(await drawing()).toBeGreaterThan(0)
  })

  it('in a hidden tab and off the screen, and goes on afterwards', async () => {
    await open(state([bridge('a', 'mmy'), bridge('b', 'm')]))
    expect(await drawing()).toBeGreaterThan(0)
    hidden = true
    await vi.advanceTimersByTimeAsync(50)
    expect(await drawing()).toBe(0)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(await drawing()).toBeGreaterThan(0)
    seen.forEach((tell) => tell(false))
    await vi.advanceTimersByTimeAsync(50)
    expect(await drawing()).toBe(0)
    seen.forEach((tell) => tell(true))
    expect(await drawing()).toBeGreaterThan(0)
  })
})

it('caps the sharpness on a phone with many pixels', async () => {
  vi.stubGlobal('devicePixelRatio', 4)
  const { canvas } = await open(state([]))
  expect(canvas.width).toBe(800)
})

describe('failing', () => {
  it('a graphics context lost while the scene was being built stops the start', async () => {
    const leave = new AbortController()
    const making = createWorld(document.createElement('canvas'), state([]), { onFirstFrame() {}, onFail() {} }, leave.signal)
    await vi.advanceTimersByTimeAsync(500)
    const world = await making
    worlds.push(world)
    lost = true
    await expect(world.start()).rejects.toThrow('lost')
  })

  it('a lost graphics context is reported', async () => {
    const { canvas, hooks } = await open(state([bridge('a', 'm')]))
    canvas.dispatchEvent(new Event('webglcontextlost'))
    expect(hooks.onFail).toHaveBeenCalled()
  })
})

describe('memory', () => {
  it('does not grow when bridges change, also while shaders are being built', async () => {
    const { world } = await open(state([bridge('a', 'mmyno'), bridge('b', 'mo')]))
    const shapes: number[] = []
    for (let i = 0; i < 20; i++) {
      world.update(state([bridge('a', 'mmyno'.slice(i % 2)), bridge(`b${i % 3}`, i % 5 ? 'mo' : '')]))
      if (i % 4) continue // the next change comes before this one is on screen
      await vi.advanceTimersByTimeAsync(800)
      shapes.push(world.memory.geometries)
    }
    world.update(state([bridge('a', 'mmyno'), bridge('b', 'mo')]))
    await vi.advanceTimersByTimeAsync(800)
    shapes.push(world.memory.geometries)
    world.update(state([]))
    await vi.advanceTimersByTimeAsync(800)
    const empty = world.memory.geometries
    expect(Math.max(...shapes)).toBeLessThan(empty * 2.5)
    world.update(state([bridge('a', 'mmyno'), bridge('b', 'mo')]))
    await vi.advanceTimersByTimeAsync(800)
    expect(world.memory.geometries).toBe(shapes[shapes.length - 1])
  })

  it('is empty after leaving, nothing runs on, and the graphics context is given back', async () => {
    const { world, canvas, hooks } = await open(state(Array.from({ length: MAX_BRIDGES }, (_, i) => bridge(`${i}`, 'mmyno')), { night: true }))
    expect(world.memory.geometries).toBeGreaterThan(20)
    world.dispose()
    await vi.runAllTimersAsync()
    expect(world.memory).toEqual({ geometries: 0, textures: 0 })
    expect(lost).toBe(true)
    canvas.dispatchEvent(new Event('webglcontextlost'))
    world.update(state([]))
    canvas.dispatchEvent(new MouseEvent('pointerdown'))
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 90 }))
    expect(canvas.style.cursor).toBe('') // no listener is left on the page
    expect(await drawing()).toBe(0)
    expect(hooks.onFail).not.toHaveBeenCalled()
  })
})
