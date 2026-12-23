'use client'

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { Drawn } from '@/components/Drawn'
import type { Project } from '@/content/projects'
import { director } from '@/engine/director'
import type { DotMove } from '@/engine/dot'
import { ease } from '@/engine/math'
import { loadPicture } from '@/engine/picture'
import { viewport } from '@/engine/viewport'
import { ARRIVE, drawJourney, here, type JourneyArt } from './journeyMap'
import css from './Journey.module.css'
import { sceneId, World } from './World'

const LEN = 3.58
const REST = 2.8
const HARD = [0.6, 1.18, 1.22, 1.27, 1.35, 1.5, 1.6, 1.9, 2.8]

export function Journey({ project }: { project: Project }) {
  const id = sceneId(project)
  const canvas = useRef<HTMLCanvasElement>(null)
  const art = useRef<JourneyArt>({ serif: 'serif', sans: 'sans-serif', images: [], titles: project.screens.map((s) => s.title) })

  useLayoutEffect(() => {
    const style = getComputedStyle(document.documentElement)
    art.current.serif = style.getPropertyValue('--font-boska') || 'serif'
    art.current.sans = style.getPropertyValue('--font-switzer') || 'sans-serif'
    art.current.images = project.screens.map(() => null)
    const forget = project.screens.flatMap((screen, i) =>
      screen.src ? [loadPicture(`/projects/${project.slug}/${screen.src}`, (image) => (art.current.images[i] = image))] : [],
    )
    return () => forget.forEach((stop) => stop())
  }, [project])

  const frame = useCallback((t: number) => {
    const el = canvas.current
    if (!el) return
    const ratio = Math.min(window.devicePixelRatio || 1, viewport.mobile ? 1.75 : 1.5)
    const [w, h] = [Math.round(viewport.w * ratio), Math.round(viewport.h * ratio)]
    if (el.width !== w || el.height !== h) {
      el.width = w
      el.height = h
    }
    const ctx = el.getContext('2d')!
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    drawJourney(ctx, t, art.current)
  }, [])

  const moves = useMemo(() => () => {
    const pose = () => {
      const t = director.time(id)
      const p = here(t)
      return { x: p.x, y: p.y, r: viewport.mobile ? 8 : 11 }
    }
    const list: DotMove[] = [{ scene: id, from: 0.72, to: ARRIVE[0], pose, ease: ease.inOutSine, arc: 0.12 }]
    return list
  }, [id])

  return (
    <World
      project={project}
      len={LEN}
      lenMobile={2.8}
      rest={REST}
      copy={[0.66, LEN]}
      moves={moves}
      frame={frame}
      hard={HARD}
      still={() => ({ ...here(REST), r: 11 })}
      place={css.copy}
    >
      <Drawn name={project.slug} />
      <canvas ref={canvas} className={css.canvas} aria-hidden="true" />
      <p className="sr-only">
        The route runs from Tbilisi through Mtskheta, Ananuri, Gudauri and Stepantsminda to Gergeti.
      </p>
    </World>
  )
}
