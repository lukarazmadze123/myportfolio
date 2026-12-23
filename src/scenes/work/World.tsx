'use client'

import Link from 'next/link'
import { useLayoutEffect, ViewTransition, type CSSProperties, type ReactNode } from 'react'
import { worldVars, type Project } from '@/content/projects'
import { director } from '@/engine/director'
import type { DotMove, PoseInput } from '@/engine/dot'
import { ink, ORANGE } from '@/engine/ink'
import { onTick } from '@/engine/loop'
import { rehearse } from '@/engine/rehearse'
import { composeStill } from '@/engine/still'
import { useScene, type SceneContext } from '@/engine/useScene'
import { viewport } from '@/engine/viewport'
import { LAP, LAP_PHONE, WIPE, wipe, type WipeTiming } from '@/engine/wipe'
import css from './world.module.css'

export const sceneId = (project: Project) => `work-${project.slug}`

export interface WorldProps {
  project: Project
  len: number
  /** Screens on a phone. The story is the same, the thumb travels less. */
  lenMobile: number
  rest: number
  timing?: WipeTiming
  /** Shown on the orange itself, before the world opens. */
  flood?: ReactNode
  /** When the copy arrives and leaves. */
  copy: [number, number]
  build?: (ctx: SceneContext) => void
  moves?: (ctx: Omit<SceneContext, 'tl'>) => DotMove[]
  /** Runs every frame while the scene is on, with its time in screens. */
  frame?: (t: number, el: HTMLElement) => void
  /** Moments that are hard to draw the first time, see engine/rehearse. */
  hard?: number[]
  /** Where the dot rests in the still version. */
  still: () => PoseInput
  /** Moves the copy, when the middle of the left side is taken. */
  place?: string
  children: ReactNode
}

export function World({ project, len, lenMobile, rest, timing = WIPE, flood, copy, build, moves, frame, hard, still, place = '', children }: WorldProps) {
  const id = sceneId(project)
  const ref = useScene({
    id,
    len,
    rest,
    build(ctx) {
      const { tl, all, q } = ctx
      const lines = all('[data-copy] > *')
      // Faded text keeps its place for keyboards and screen readers, only the pointer has to miss it.
      const link = q('[data-copy] a')
      // One tween for each line: with `stagger` all but the first forget their start when the page is measured again.
      lines.forEach((line, i) =>
        tl.fromTo(line, { yPercent: 40, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.16, ease: 'power2.out' }, copy[0] + i * 0.035),
      )
      tl.fromTo(link, { pointerEvents: 'none' }, { pointerEvents: 'auto', duration: 0.001 }, copy[0] + 0.14)
      // Not before the world is open: a hairline under the edge of the circle stops the picture for a moment.
      tl.fromTo(link, { '--line': 0 }, { '--line': 1, duration: 0.16, ease: 'power2.inOut' }, copy[0] + 0.13)
      if (copy[1] < len) {
        tl.to(lines, { yPercent: -30, opacity: 0, duration: 0.14, stagger: 0.02, ease: 'power1.in' }, copy[1])
        tl.to(link, { pointerEvents: 'none', duration: 0.001 }, copy[1] + 0.06)
      }
      build?.(ctx)
    },
    moves,
  })

  useLayoutEffect(() => {
    const el = ref.current!
    if (viewport.still) return composeStill(el, () => frame?.(rest, el), still)
    const orange = el.querySelector<HTMLElement>('[data-flood]')!
    const ground = el.querySelector<HTMLElement>('[data-ground]')!
    let state = ''
    const forget = rehearse([el.querySelector<HTMLElement>('.stage')!], (hard ?? [0.6, rest]).map((t) => ({ play: () => frame?.(t, el), opening: t < timing.open[1] })))
    const untick = onTick('dom', () => {
      const y = director.y
      // Its stage is somewhere on the screen. Before its time it slides in with the page, unseen.
      if (y < director.at(id, 0) - viewport.h * 1.2 || y > director.at(id, len) + viewport.h * 1.2) return
      const w = wipe(id, timing)
      const next = w.full ? 'full' : `${w.x.toFixed(1)} ${w.y.toFixed(1)} ${w.out.toFixed(1)} ${w.inner.toFixed(1)}`
      if (next !== state) {
        state = next
        orange.style.visibility = w.full || w.out <= 0 ? 'hidden' : 'visible'
        orange.style.clipPath = `circle(${w.out.toFixed(1)}px at ${w.x.toFixed(1)}px ${w.y.toFixed(1)}px)`
        ground.style.clipPath = w.full ? 'none' : `circle(${w.inner.toFixed(1)}px at ${w.x.toFixed(1)}px ${w.y.toFixed(1)}px)`
        // Once it is open it also covers the links of the world below.
        ground.style.pointerEvents = w.full ? 'auto' : ''
      }
      if (w.out > 0) ink.cover(ORANGE, { x: w.x, y: w.y, r: w.out })
      if (w.inner > 0) {
        ink.cover(project.world, w.full ? undefined : { x: w.x, y: w.y, r: w.inner })
        frame?.(director.time(id), el)
      }
    })
    return () => {
      untick()
      forget()
    }
  }, [frame, hard, id, len, project, ref, rest, still, timing])

  return (
    <section
      className="scene"
      id={id}
      data-scene={id}
      ref={ref}
      style={{ '--len': len, '--len-m': lenMobile, '--lap': LAP, '--lap-m': LAP_PHONE, ...worldVars(project) } as CSSProperties}
    >
      <div className={`stage ${css.stage}`}>
        <div className={css.flood} data-flood>
          {flood}
        </div>
        <div className={css.ground} data-ground>
          <div className={`${css.copy} ${project.name.length > 9 ? css.long : ''} ${place}`} data-copy>
            <ViewTransition name={`name-${project.slug}`} share="morph" default="none">
              <h3 className={css.name}>{project.name}</h3>
            </ViewTransition>
            <p className={css.summary}>{project.summary}</p>
            <p className={css.role}>{project.role}</p>
            <p className={css.more}>
              <Link
                className="link"
                href={`/work/${project.slug}`}
                aria-label={`Read the ${project.name} case study`}
                onNavigate={() => (ref.current!.dataset.leaving = '')}
              >
                Read the case study
              </Link>
            </p>
          </div>
          {children}
        </div>
      </div>
    </section>
  )
}
