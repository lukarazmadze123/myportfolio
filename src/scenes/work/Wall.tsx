'use client'

import { useCallback, useMemo } from 'react'
import type { Project } from '@/content/projects'
import type { DotMove, PoseInput } from '@/engine/dot'
import { ease, lerp, unlerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'
import css from './Wall.module.css'
import { sceneId, World } from './World'

/**
 * The scene for every project that has no story of its own. Its screens wait at the bottom edge;
 * the dot pulls them up one after another and stays in the last one as the pin that holds it.
 */

const START = 0.78
/** One print: reach down for it, carry it up, let it swing. */
const STEP = 0.56
const GRAB = 0.18
const CARRY = 0.24

/** Where the prints hang: pin position in shares of the screen, width in shares of the screen, tilt in degrees. */
const HANG = {
  wide: [
    { x: 0.62, y: 0.2, w: 0.34, tilt: -1.4 },
    { x: 0.79, y: 0.29, w: 0.31, tilt: 1.8 },
    { x: 0.67, y: 0.42, w: 0.33, tilt: -0.8 },
    { x: 0.82, y: 0.5, w: 0.27, tilt: 1.1 },
  ],
  narrow: [
    { x: 0.42, y: 0.46, w: 0.74, tilt: -2 },
    { x: 0.62, y: 0.54, w: 0.7, tilt: 2.2 },
    { x: 0.45, y: 0.63, w: 0.76, tilt: -1 },
    { x: 0.6, y: 0.68, w: 0.64, tilt: 1.4 },
  ],
}
const hang = (i: number) => {
  const spot = HANG[viewport.mobile ? 'narrow' : 'wide'][i % 4]
  return { ...spot, x: spot.x * viewport.w, y: spot.y * viewport.h, w: spot.w * viewport.w }
}
/** The top edge of a print that still waits. Later prints stand a little lower. */
const waiting = (i: number) => ({ x: hang(i).x + (i % 2 ? -1 : 1) * viewport.w * 0.03, y: viewport.h * (0.9 + i * 0.022) })

const radius = () => (viewport.mobile ? 8 : 11)
/** The pin sits just inside the top edge of the paper. */
const inset = () => radius() * 1.9

export function Wall({ project }: { project: Project }) {
  const id = sceneId(project)
  const prints = project.screens.slice(0, 4)
  const len = START + STEP * prints.length + 0.95
  const rest = START + STEP * prints.length + 0.1

  const frame = useCallback((t: number, el: HTMLElement) => {
    el.querySelectorAll<HTMLElement>('[data-print]').forEach((print, i) => {
      const to = hang(i)
      const from = waiting(i)
      const s = t - (START + STEP * i + GRAB)
      const k = ease.inOutSine(unlerp(0, CARRY, s))
      const settle = Math.max(0, s - CARRY)
      // Trails behind the hand, then swings out like anything that hangs from one pin.
      const swing = (i % 2 ? 5 : -5) * (s < CARRY ? Math.sin((k * Math.PI) / 2) : Math.exp(-7 * settle) * Math.cos(17 * settle))
      const angle = lerp(0, to.tilt, k) + swing
      print.style.width = `${to.w.toFixed(1)}px`
      print.style.transformOrigin = `50% ${inset()}px`
      print.style.transform = `translate(${(lerp(from.x, to.x, k) - to.w / 2).toFixed(1)}px, ${(lerp(from.y, to.y, k) - inset()).toFixed(1)}px) rotate(${angle.toFixed(2)}deg)`
      print.toggleAttribute('data-pinned', s >= CARRY + 0.02)
    })
  }, [])

  const moves = useMemo(
    () => () =>
      prints.flatMap((_, i): DotMove[] => {
        const at = START + STEP * i
        return [
          { scene: id, from: at, to: at + GRAB, pose: () => ({ ...waiting(i), r: radius() }), ease: ease.inOutSine, arc: i % 2 ? 0.12 : -0.12 },
          {
            scene: id,
            from: at + GRAB,
            to: at + GRAB + CARRY,
            path: (k): PoseInput => ({ x: lerp(waiting(i).x, hang(i).x, k), y: lerp(waiting(i).y, hang(i).y, k), r: radius() }),
            ease: ease.inOutSine,
          },
        ]
      }),
    [id, prints],
  )

  return (
    <World
      project={project}
      len={len}
      lenMobile={len * 0.78}
      rest={rest}
      copy={[0.66, len]}
      moves={moves}
      frame={frame}
      still={() => ({ x: hang(prints.length - 1).x, y: hang(prints.length - 1).y, r: radius() })}
    >
      {prints.map((screen, i) => (
        <figure key={screen.title} className={css.print} data-print data-look={i % 3}>
          {screen.src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/projects/${project.slug}/${screen.src}`} alt={screen.alt} loading="lazy" decoding="async" />
          ) : (
            <div className={css.blank} role="img" aria-label={`${screen.alt}, picture to follow`}>
              <span>{project.name}</span>
              <strong>{screen.title}</strong>
            </div>
          )}
        </figure>
      ))}
    </World>
  )
}
