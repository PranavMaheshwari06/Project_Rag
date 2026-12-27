import { act, cleanup, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Scene, { type Bridge } from './Scene'
import type { State, World } from './world'

type Hooks = { onFirstFrame: () => void; onFail: (reason: unknown) => void }
const made: { canvas: HTMLCanvasElement; hooks: Hooks; signal: AbortSignal; world: World }[] = []
let build: () => Promise<void>
vi.mock('./world', () => ({
  createWorld: async (canvas: HTMLCanvasElement, _first: State, hooks: Hooks, signal: AbortSignal) => {
    const world = { update: vi.fn(), start: vi.fn(async () => {}), turn: vi.fn(), dispose: vi.fn(), memory: { geometries: 0, textures: 0 } }
    made.push({ canvas, hooks, signal, world })
    await build()
    return world
  },
}))

// jsdom has neither; `near` says whether the scene is close to the screen
let near: (yes: boolean) => void
let media: string[]
beforeEach(() => {
  made.length = 0
  media = []
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  build = async () => {}
  const watching = new Set<(yes: boolean) => void>()
  near = (yes) => watching.forEach((w) => w(yes))
  vi.stubGlobal('IntersectionObserver', class {
    tell: (yes: boolean) => void
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { this.tell = (isIntersecting) => callback([{ isIntersecting }]) }
    observe() { watching.add(this.tell) }
    disconnect() { watching.delete(this.tell) }
  })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: media.some((m) => query.includes(m)), addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const BRIDGES: Bridge[] = [{ slug: 'a', university: 'TUM', sign: ['TUM', 'Informatics'], planks: [{ id: 'x', kind: 'meets' }] }]
const comeNear = () => act(async () => {
  near(true)
  await vi.dynamicImportSettled()
})
const stage = () => document.querySelector('.scene')?.getAttribute('data-stage')

it('shows the still picture at once and builds nothing before it is near the screen', async () => {
  render(<Scene bridges={BRIDGES} />)
  expect(document.querySelector('picture img')?.getAttribute('src')).toBe('/scene/day-wide.webp')
  await act(async () => near(false))
  expect(made).toHaveLength(0)
  await comeNear()
  expect(made).toHaveLength(1)
  expect(stage()).toBe('waiting') // the picture stays until the first 3D frame
  act(() => made[0].hooks.onFirstFrame())
  expect(stage()).toBe('on')
  expect(screen.getByRole('button', { name: 'Turn the model left' })).toBeTruthy()
})

it('never shows the picture of made-up bridges in place of a visitor’s own', () => {
  render(<Scene bridges={BRIDGES} view="lane" />)
  expect(document.querySelector('picture')).toBeNull()
  expect(screen.getByText('Building the model…')).toBeTruthy()
})

it.each([
  ['the 3D cannot start', async () => { build = async () => { throw new Error('no fast WebGL 2') }; await comeNear() }],
  ['the 3D stops later', async () => { await comeNear(); act(() => { made[0].hooks.onFirstFrame(); made[0].hooks.onFail('lost') }) }],
])('goes back to the still picture when %s', async (_, fail) => {
  render(<Scene bridges={BRIDGES} />)
  await fail()
  expect(stage()).toBe('off')
  expect(console.warn).toHaveBeenCalledWith('The 3D scene is off:', expect.anything())
  expect(document.querySelector('canvas')).toBeNull()
  expect(document.querySelector('picture')).not.toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})

it('goes back to the still picture when an update fails', async () => {
  const { rerender } = render(<Scene bridges={BRIDGES} />)
  await comeNear()
  vi.mocked(made[0].world.update).mockImplementation(() => { throw new Error('lost') })
  rerender(<Scene bridges={[]} />)
  expect(stage()).toBe('off')
  expect(document.querySelector('canvas')).toBeNull()
  expect(made[0].world.dispose).toHaveBeenCalled()
})

it('leaving the page frees the 3D, also while it is still being built', async () => {
  const first = render(<Scene bridges={BRIDGES} />)
  await comeNear()
  first.unmount()
  expect(made[0].world.dispose).toHaveBeenCalled()

  let finish = () => {}
  build = () => new Promise((resolve) => { finish = resolve })
  const second = render(<Scene bridges={BRIDGES} />)
  await comeNear()
  second.unmount()
  expect(made[1].signal.aborted).toBe(true)
  await act(async () => finish())
  expect(made[1].world.dispose).toHaveBeenCalled()
  expect(made[1].world.start).not.toHaveBeenCalled()
})

it('a context lost while the 3D is still being built ends the building and keeps the picture', async () => {
  let finish = () => {}
  build = () => new Promise((resolve) => { finish = resolve })
  render(<Scene bridges={BRIDGES} />)
  await comeNear()
  act(() => made[0].hooks.onFail('lost'))
  expect(made[0].signal.aborted).toBe(true)
  await act(async () => finish())
  expect(made[0].world.dispose).toHaveBeenCalled()
  expect(made[0].world.start).not.toHaveBeenCalled()
  expect(stage()).toBe('off')
})

it('a browser that is too old for it keeps the picture and the page', () => {
  vi.stubGlobal('IntersectionObserver', undefined)
  render(<Scene bridges={BRIDGES} />)
  expect(stage()).toBe('off')
  expect(document.querySelector('picture')).not.toBeNull()
})

it('strict mode mounts twice and leaves one canvas', async () => {
  render(<StrictMode><Scene bridges={BRIDGES} /></StrictMode>)
  await comeNear()
  expect(document.querySelectorAll('canvas')).toHaveLength(1)
})

it('tells the 3D about less motion, night and what changed while it was being built', async () => {
  media = ['reduced-motion', 'color-scheme: dark']
  let finish = () => {}
  build = () => new Promise((resolve) => { finish = resolve })
  const { rerender } = render(<Scene bridges={BRIDGES} />)
  await comeNear()
  rerender(<Scene bridges={BRIDGES} selected="a" plank="x" />)
  await act(async () => finish())
  expect(made[0].world.update).toHaveBeenLastCalledWith(expect.objectContaining({ still: true, night: true, selected: 'a', plank: 'x' }))
})

// three.js is large: only files of the scene may name it, and pages reach those only through Scene.tsx
it('three.js is loaded only through Scene.tsx, after the page', () => {
  const files = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../stage/**'], { query: '?raw', import: 'default', eager: true })
  const LIGHT = /\/scene\/(Scene|config)'$/ // what a page may import from here
  const imports = Object.entries(files).flatMap(([file, text]) =>
    [...text.matchAll(/^(?:import|export)\s+(type\s)?[^'\n]*?from\s+('[^']+')|^import\s+()('[^']+')/gm)].map((m) => ({ file, type: !!m[1], from: m[2] ?? m[4] })))
  const real = imports.filter((i) => !i.type)
  const scene = (file: string) => file.startsWith('./')
  expect(real.filter((i) => i.from.startsWith("'three")).every((i) => scene(i.file) && i.file !== './Scene.tsx' && i.file !== './config.ts')).toBe(true)
  expect(real.filter((i) => i.from.startsWith("'three")).length).toBeGreaterThan(3)
  expect(real.filter((i) => !scene(i.file) && i.from.includes('/scene/') && !LIGHT.test(i.from))).toEqual([])
  expect(real.filter((i) => i.file === './Scene.tsx' && i.from.startsWith("'./")).map((i) => i.from)).toEqual(["'./scene.css'"])
})
