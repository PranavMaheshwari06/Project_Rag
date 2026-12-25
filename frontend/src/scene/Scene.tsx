// The 3D bridges in a page. Decorative: the page around it says the same in words and works without it. It starts as a still
// picture or a plain field, loads the 3D when it comes near the screen, and goes back to the still version when the 3D fails.
import { useEffect, useRef, useState } from 'react'
import { useMedia, useReducedMotion } from '../design/motion'
import { Icon } from '../ui/icons'
import type { ViewName } from './config'
import type { Bridge, State, World } from './world'
import './scene.css'

export type { Bridge }
const TURN = 0.3
const DARK = '(prefers-color-scheme: dark)'
const NARROW = '(max-width: 700px)'

export type Stage = 'waiting' | 'on' | 'off'

/** The same view as a photo of the model, day or night, wide or tall. Its bridges are made up. */
export const StillPicture = () => (
  <picture aria-hidden="true">
    <source media={`${DARK} and ${NARROW}`} srcSet="/scene/night-tall.webp" />
    <source media={DARK} srcSet="/scene/night-wide.webp" />
    <source media={NARROW} srcSet="/scene/day-tall.webp" />
    <img src="/scene/day-wide.webp" alt="" onLoad={() => performance.mark('scene-picture')} />
  </picture>
)

export interface SceneProps {
  bridges: readonly Bridge[]
  /** slug of the chosen bridge; without it the student visits every bridge */
  selected?: string
  /** id of the chosen plank of that bridge */
  plank?: string
  view?: ViewName
  onPick?: (slug: string, plank?: string) => void
  /** 'off': the 3D cannot run here, so the page need not keep room for it */
  onStage?: (stage: Stage) => void
}

export default function Scene({ bridges, selected, plank, view = 'home', onPick, onStage }: SceneProps) {
  const host = useRef<HTMLDivElement>(null)
  const world = useRef<World | null>(null)
  const giveUp = useRef<(reason: unknown) => void>(() => {})
  const [stage, setStage] = useState<Stage>('waiting')
  const night = useMedia(DARK), still = useReducedMotion()
  const next: State = { bridges, selected, plank, view, night, still, onPick }
  const state = useRef(next) // the 3D is built later and starts from the newest one

  useEffect(() => {
    const el = host.current!
    // a new canvas each time: one that has lost its graphics context never gets a working one again
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    const leave = new AbortController(), { signal } = leave
    const stop = () => {
      world.current?.dispose()
      world.current = null
      canvas.remove()
    }
    const off = (reason: unknown) => {
      stop()
      if (signal.aborted) return
      leave.abort() // also ends a build that is still running
      console.warn('The 3D scene is off:', reason)
      setStage('off')
    }
    giveUp.current = off
    const start = async () => {
      // the signs are painted once, so their font comes first; without it they are painted in the fallback font
      const [{ createWorld }] = await Promise.all([import('./world'), document.fonts?.load("700 100px 'Road Sign'").catch(() => null)])
      if (signal.aborted) return
      el.prepend(canvas)
      const onFirstFrame = () => {
        performance.mark('scene-3d')
        setStage('on')
      }
      const made = await createWorld(canvas, state.current, { onFirstFrame, onFail: off }, signal)
      if (signal.aborted) return made.dispose()
      world.current = made
      if (import.meta.env.DEV) Object.assign(canvas, { world: made }) // read by e2e/scene.spec.ts
      made.update(state.current)
      await made.start()
    }
    if (typeof IntersectionObserver === 'undefined') return off('this browser is too old')
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      near.disconnect()
      start().catch(off)
    }, { rootMargin: '200px' })
    near.observe(el)
    return () => {
      leave.abort()
      near.disconnect()
      stop()
    }
  }, [])

  useEffect(() => {
    state.current = next
    try {
      world.current?.update(next)
    } catch (error) {
      giveUp.current(error)
    }
  }, [bridges, selected, plank, view, night, still, onPick])

  useEffect(() => onStage?.(stage), [stage, onStage])

  return (
    <div className="scene" data-stage={stage} ref={host}>
      {/* the still picture shows made-up bridges, so it never stands in for a visitor's own */}
      {view === 'home' && <StillPicture />}
      {view !== 'home' && stage !== 'on' && (
        <p className="scene-note">
          {stage === 'waiting' ? 'Building the model…' : 'The 3D model cannot run here. Everything else works without it.'}
        </p>
      )}
      {stage === 'on' && (
        <div className="scene-turn">
          <button type="button" aria-label="Turn the model left" onClick={() => world.current?.turn(-TURN)}><Icon name="left" /></button>
          <button type="button" aria-label="Turn the model right" onClick={() => world.current?.turn(TURN)}><Icon name="right" /></button>
        </div>
      )}
    </div>
  )
}
