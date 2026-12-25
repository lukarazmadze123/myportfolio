'use client'

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { Drawn } from '@/components/Drawn'
import type { Project } from '@/content/projects'
import { director } from '@/engine/director'
import type { DotMove } from '@/engine/dot'
import { ease } from '@/engine/math'
import { loading } from '@/engine/loading'
import { pointer } from '@/engine/pointer'
import { viewport } from '@/engine/viewport'
import { TravelMap } from '@/gl/map'
import { ARRIVE, CARDS, cards, drawNames, here, LEN, lean, shot, STILL_AT, type Type } from './road'
import css from './Journey.module.css'
import { sceneId, World } from './World'

const REST = STILL_AT
const HARD = [0.3, ...ARRIVE]

/** Stays when the visitor reads a case study and comes back: the map is on the graphics card already. */
let chart: TravelMap | null = null

export function Journey({ project }: { project: Project }) {
  const id = sceneId(project)
  const canvas = useRef<HTMLCanvasElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const album = useRef<HTMLDivElement>(null)
  const type = useRef<Type>({ label: 'sans-serif', detail: 'sans-serif' })

  // The postcards are fetched once the page is in, so they are there before they slide into sight.
  useLayoutEffect(() => {
    const pictures = [...album.current!.querySelectorAll<HTMLImageElement>('img[data-src]')]
    const fetch = () => {
      if (!loading.done && !viewport.still) return
      stop()
      for (const picture of pictures) if (!picture.src) picture.src = picture.dataset.src!
    }
    const stop = loading.subscribe(fetch)
    fetch()
    return stop
  }, [])

  useLayoutEffect(() => {
    const style = getComputedStyle(document.documentElement)
    type.current = { label: style.getPropertyValue('--font-holtwood') || 'sans-serif', detail: style.getPropertyValue('--font-iceberg') || 'sans-serif' }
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
    cards(t).forEach((card, i) => {
      const figure = album.current!.children[i] as HTMLElement
      figure.style.visibility = card.shown ? 'visible' : 'hidden'
      figure.style.width = `${card.w.toFixed(1)}px`
      figure.style.transform = `translate3d(${card.x.toFixed(1)}px, ${card.y.toFixed(1)}px, 0) rotate(${card.turn.toFixed(2)}deg)`
    })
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
      lenMobile={2.5}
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
      <div ref={album} aria-hidden="true">
        {CARDS.map(({ place, src }) => (
          <figure key={place.name} className={css.card}>
            {/* eslint-disable-next-line @next/next/no-img-element -- set from the script, once the page is in */}
            <img data-src={src} alt="" width={800} height={600} decoding="async" />
            <figcaption>
              {place.name} <span>{place.metres.toLocaleString('en')} m</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <p className="sr-only">
        A map with real mountains shows the road from Tbilisi through Mtskheta, Ananuri, Gudauri and Stepantsminda to the church at Gergeti, with the height of each place.
      </p>
    </World>
  )
}
