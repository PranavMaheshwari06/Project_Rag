import { act, cleanup, render } from '@testing-library/react'
import { StrictMode, useRef, type ComponentProps } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Stage from './Stage'
import type { Frame, World } from './world'

let made: { canvas: HTMLCanvasElement; world: World; frames: Frame[] }[]
let build: () => void, busy: boolean, media: string[]
vi.mock('./world', () => ({
  createWorld: (canvas: HTMLCanvasElement) => {
    build()
    const frames: Frame[] = []
    const world = { frame: vi.fn((_: number, __: number, f: Frame) => (frames.push(f), busy)), resize: vi.fn(), dispose: vi.fn(), memory: { geometries: 0, textures: 0 } }
    made.push({ canvas, world, frames })
    return world
  },
}))

let queue: FrameRequestCallback[]
const nextFrame = () => act(() => queue.splice(0).forEach((f) => f(performance.now())))
beforeEach(() => {
  made = []
  queue = []
  media = []
  busy = false
  build = () => {}
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('requestIdleCallback', (f: () => void) => setTimeout(f, 0))
  vi.stubGlobal('cancelIdleCallback', clearTimeout)
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => queue.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => (queue = []))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: media.some((m) => query.includes(m)), addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function Page(props: Omit<ComponentProps<typeof Stage>, 'page'>) {
  const page = useRef<HTMLDivElement>(null)
  return (
    <div ref={page}>
      <Stage page={page} {...props} />
      <section data-scene="hero"><div data-slot /></section>
      <section data-scene="long" data-night=""><div data-track /></section>
    </div>
  )
}
const loaded = () => act(async () => {
  await new Promise((r) => setTimeout(r, 5))
  await vi.dynamicImportSettled()
})
const stage = () => document.querySelector('.stage')?.getAttribute('data-stage')

it('loads after the page, draws the section on screen with what the page says, and rests when nothing moves', async () => {
  const onStage = vi.fn(), onScroll = vi.fn()
  const { rerender } = render(<Page scenes={{ hero: { city: 1, kinds: ['meets'], shown: 0 } }} onStage={onStage} onScroll={onScroll} />)
  expect(stage()).toBe('waiting')
  expect(made).toHaveLength(0)
  await loaded()
  expect(stage()).toBe('on')
  expect(onStage).toHaveBeenLastCalledWith('on')
  nextFrame()
  expect(made[0].frames[0].a).toMatchObject({ scene: { name: 'long', state: {} }, dark: true, mark: -1 }) // jsdom has no layout: every box is 0 high, so the last one counts
  expect(onScroll).toHaveBeenCalledWith('long', expect.any(Number))
  nextFrame()
  const drawn = made[0].frames.length
  nextFrame()
  expect(made[0].frames).toHaveLength(drawn) // at rest
  rerender(<Page scenes={{ long: { kinds: ['meets'] } }} mark={0} />)
  nextFrame()
  expect(made[0].frames[made[0].frames.length - 1].a).toMatchObject({ scene: { state: { kinds: ['meets'] } }, mark: 0 })
  act(() => void window.dispatchEvent(new Event('scroll')))
  expect(queue).toHaveLength(1)
})

it('keeps drawing while blocks move', async () => {
  busy = true
  render(<Page scenes={{}} />)
  await loaded()
  for (let i = 0; i < 5; i++) nextFrame()
  expect(made[0].frames).toHaveLength(5)
})

it.each([
  ['cannot start', async () => { build = () => { throw new Error('no fast WebGL 2') }; await loaded() }],
  ['loses its graphics context', async () => { await loaded(); act(() => void made[0].canvas.dispatchEvent(new Event('webglcontextlost'))) }],
  ['fails while drawing', async () => { await loaded(); vi.mocked(made[0].world.frame).mockImplementation(() => { throw new Error('x') }); nextFrame() }],
])('goes away when the 3D %s', async (_, fail) => {
  const onStage = vi.fn()
  render(<Page scenes={{}} onStage={onStage} />)
  await fail()
  expect(stage()).toBe('off')
  expect(onStage).toHaveBeenLastCalledWith('off')
  expect(document.querySelector('canvas')).toBeNull()
  if (made[0]) expect(made[0].world.dispose).toHaveBeenCalledOnce()
  expect(queue).toHaveLength(0)
})

it('frees everything on leaving, also when it leaves before the 3D has loaded', async () => {
  const early = render(<Page scenes={{}} />)
  early.unmount()
  await loaded()
  expect(made).toHaveLength(0)
  const { unmount } = render(<StrictMode><Page scenes={{}} /></StrictMode>)
  await loaded()
  expect(made).toHaveLength(1)
  unmount()
  expect(made[0].world.dispose).toHaveBeenCalledOnce()
  window.dispatchEvent(new Event('scroll'))
  expect(queue).toHaveLength(0)
})
