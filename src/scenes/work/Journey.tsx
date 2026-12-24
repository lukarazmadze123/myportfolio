'use client'

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { Drawn } from '@/components/Drawn'
import type { Project } from '@/content/projects'
import { director } from '@/engine/director'
import type { DotMove } from '@/engine/dot'
import { ease } from '@/engine/math'
import { pointer } from '@/engine/pointer'
import { viewport } from '@/engine/viewport'
import { TravelMap } from '@/gl/map'
import { ARRIVE, drawNames, here, lean, shot, STILL_AT, type Type } from './road'
import css from './Journey.module.css'
import { sceneId, World } from './World'

const LEN = 5.1
const REST = STILL_AT
const HARD = [0.3, 0.98, 1.6, 2.2, 2.85, 3.4, 3.85]

/** Stays when the visitor reads a case study and comes back: the map is on the graphics card already. */
let chart: TravelMap | null = null

export function Journey({ project }: { project: Project }) {
  const id = sceneId(project)
  const canvas = useRef<HTMLCanvasElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const type = useRef<Type>({ display: 'sans-serif', sans: 'sans-serif' })

  useLayoutEffect(() => {
    const style = getComputedStyle(document.documentElement)
    type.current = { display: style.getPropertyValue('--font-cabinet') || 'sans-serif', sans: style.getPropertyValue('--font-switzer') || 'sans-serif' }
    // Without motion the map is a plain picture in the page.
    if (viewport.still) return
    chart ??= new TravelMap()
    const { canvas: ground } = chart
    host.current!.appendChild(ground)
    let form = chart.form
    let stop = chart.load()
    const turned = () => {
      if (!chart || chart.form === form) return
      form = chart.form
      stop()
      stop = chart.load()
    }
    const unwatch = director.onMeasure(turned)
    return () => {
      unwatch()
      stop()
      ground.remove()
    }
  }, [])

  const frame = useCallback((t: number) => {
    const el = canvas.current
    if (!el) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const [w, h] = [Math.round(viewport.w * ratio), Math.round(viewport.h * ratio)]
    if (el.width !== w || el.height !== h) {
      el.width = w
      el.height = h
    }
    // The visitor looks a little from one side, then from the other.
    lean.x = viewport.still ? 0 : (pointer.x - 0.5) * 2 * pointer.seen
    lean.y = viewport.still ? 0 : (pointer.y - 0.5) * 2 * pointer.seen
    const ctx = el.getContext('2d')!
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    drawNames(ctx, t, type.current)
    if (viewport.still) return
    chart?.draw(shot(t))
  }, [])

  const moves = useMemo(
    () => () => {
      const pose = () => ({ ...here(director.time(id)), r: viewport.mobile ? 8 : 11 })
      const list: DotMove[] = [{ scene: id, from: 0.72, to: ARRIVE[0], pose, ease: ease.inOutSine, arc: 0.12 }]
      return list
    },
    [id],
  )

  return (
    <World
      project={project}
      len={LEN}
      lenMobile={4}
      rest={REST}
      copy={[0.66, LEN]}
      moves={moves}
      frame={frame}
      hard={HARD}
      still={() => ({ ...here(REST), r: 11 })}
      place={css.copy}
    >
      <picture className={css.still}>
        <source media="(max-aspect-ratio: 1/1)" srcSet="/map/still-tall.webp" />
        <img src="/map/still-wide.webp" alt="" loading="lazy" decoding="async" />
      </picture>
      <div ref={host} className={css.view} data-chart aria-hidden="true" />
      <Drawn name={project.slug} />
      <canvas ref={canvas} className={css.canvas} aria-hidden="true" />
      <p className="sr-only">
        A map with real mountains shows the road from Tbilisi through Mtskheta, Ananuri, Gudauri and Stepantsminda to the church at Gergeti, with the height of each place.
      </p>
    </World>
  )
}
