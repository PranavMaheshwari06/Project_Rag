// The 3D stage behind a page. The page marks its sections with data-scene and the free place in each with data-slot; the
// blocks stand in the slot of the section the reader is at, and turn into the next one while the page scrolls. Decorative:
// the page says the same in words and is complete without it. Loads after the page, and goes away when the 3D fails.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useMedia, useReducedMotion } from '../design/motion'
import type { Scene, SceneName, Scenes } from './layouts'
import { passed, place, through } from './story'
import type { Shot, World } from './world'
import './stage.css'

const DARK = '(prefers-color-scheme: dark)'
const MOUSE = '(hover: hover) and (pointer: fine)'
export type StageState = 'waiting' | 'on' | 'off'

export interface StageProps {
  page: RefObject<HTMLElement>
  /** what each section shows now; a section without an entry shows its scene as it is */
  scenes: Partial<Scenes>
  /** the requirement the marker stands above in the long scene */
  mark?: number
  onStage?: (stage: StageState) => void
  /** how far each section with a data-track has scrolled, 0 to 1 */
  onScroll?: (name: SceneName, done: number) => void
}

export default function Stage({ page, scenes, mark = -1, onStage, onScroll }: StageProps) {
  const host = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<StageState>('waiting')
  const still = useReducedMotion(), night = useMedia(DARK)
  const next = { scenes, mark, night, onScroll }
  const props = useRef(next) // the 3D is built later and draws the newest one
  const wake = useRef(() => {})

  useLayoutEffect(() => {
    props.current = next
    wake.current()
  })

  useEffect(() => {
    // a new canvas each time: one that has lost its graphics context never gets a working one again
    const canvas = document.createElement('canvas')
    const leave = new AbortController(), { signal } = leave
    let world: World | null = null, frame = 0, last = 0, seenY = -1, pointer = 0
    const stop = () => {
      leave.abort()
      cancelAnimationFrame(frame)
      wake.current = () => {}
      world?.dispose()
      world = null
      canvas.remove()
    }
    const off = (reason: unknown) => {
      if (signal.aborted) return
      stop()
      console.warn('The 3D stage is off:', reason)
      setStage('off')
    }

    const draw = (now: number) => {
      frame = 0
      const root = page.current
      if (!world || !root) return
      const { scenes, mark, night, onScroll } = props.current, header = root.getBoundingClientRect().top + scrollY
      const sections = [...root.querySelectorAll<HTMLElement>('[data-scene]')].map((el) => {
        const track = el.querySelector('[data-track]')
        return { el, name: el.dataset.scene as SceneName, box: el.getBoundingClientRect(), track: track?.getBoundingClientRect() }
      })
      if (!sections.length) return
      for (const s of sections) if (s.track) onScroll?.(s.name, through(s.track, innerHeight, header))
      const shot = (s: (typeof sections)[number]): Shot => ({
        scene: { name: s.name, state: scenes[s.name] ?? {} } as Scene,
        rect: (s.el.querySelector('[data-slot]') ?? s.el).getBoundingClientRect(),
        dark: night || 'night' in s.el.dataset,
        p: s.track ? through(s.track, innerHeight, header) : passed(s.box, innerHeight),
        mark,
      })
      const { a, b, t } = place(sections.map((s) => s.box), innerHeight)
      const dt = Math.min(0.1, (now - last) / 1000), y = scrollY
      last = now
      try {
        const busy = world.frame(now / 1000, dt, { a: shot(sections[a]), b: shot(sections[b]), t, pointer })
        if (busy || y !== seenY) frame ||= requestAnimationFrame(draw)
      } catch (error) {
        off(error)
      }
      seenY = y
    }
    /** draws only while something moves; a hidden tab gets no frames */
    wake.current = () => {
      if (!world || frame) return
      last = performance.now()
      frame = requestAnimationFrame(draw)
    }

    const start = async () => {
      const { createWorld } = await import('./world')
      if (signal.aborted) return
      host.current!.append(canvas)
      world = createWorld(canvas, { still })
      if (import.meta.env.DEV) Object.assign(canvas, { world }) // read by e2e/stage.spec.ts
      const listen = { passive: true, signal }, go = () => wake.current()
      addEventListener('scroll', go, listen)
      addEventListener('resize', () => { world?.resize(); go() }, listen)
      if (!still && matchMedia(MOUSE).matches) addEventListener('pointermove', (e) => { pointer = (e.clientX / innerWidth) * 2 - 1; go() }, listen)
      canvas.addEventListener('webglcontextlost', () => off('the graphics context was lost'), { signal })
      setStage('on')
      go()
    }
    // the page comes first: the 3D loads when the browser has nothing else to do
    const later = typeof requestIdleCallback === 'function' ? requestIdleCallback(() => void start().catch(off), { timeout: 2000 }) : setTimeout(() => void start().catch(off), 200)
    return () => {
      if (typeof cancelIdleCallback === 'function') cancelIdleCallback(later as number)
      else clearTimeout(later)
      stop()
    }
  }, [page, still])

  useEffect(() => onStage?.(stage), [stage, onStage])

  return <div className="stage" data-stage={stage} ref={host} aria-hidden="true" />
}
