'use client'

import { useCallback, useMemo } from 'react'
import { Print } from '@/components/Print'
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
  // One or two have the wall to themselves.
  few: {
    wide: [
      { x: 0.68, y: 0.155, w: 0.5, tilt: -1.4 },
      { x: 0.77, y: 0.48, w: 0.4, tilt: 1.8 },
    ],
    narrow: [
      { x: 0.48, y: 0.45, w: 0.86, tilt: -1.6 },
      { x: 0.56, y: 0.62, w: 0.78, tilt: 2 },
    ],
  },
  many: {
    wide: [
      { x: 0.62, y: 0.2, w: 0.36, tilt: -1.4 },
      { x: 0.8, y: 0.29, w: 0.33, tilt: 1.8 },
      { x: 0.66, y: 0.42, w: 0.35, tilt: -0.8 },
      { x: 0.82, y: 0.52, w: 0.3, tilt: 1.1 },
    ],
    narrow: [
      { x: 0.42, y: 0.46, w: 0.74, tilt: -2 },
      { x: 0.62, y: 0.54, w: 0.7, tilt: 2.2 },
      { x: 0.45, y: 0.63, w: 0.76, tilt: -1 },
      { x: 0.6, y: 0.68, w: 0.64, tilt: 1.4 },
    ],
  },
}
const hang = (i: number, count: number) => {
  const { w, h, mobile } = viewport
  const spot = HANG[count > 2 ? 'many' : 'few'][mobile ? 'narrow' : 'wide'][i]
  return { ...spot, x: spot.x * w, y: spot.y * h, w: spot.w * Math.min(w, h * 1.9) }
}
/** The top edge of a print that still waits. Later prints stand a little lower. */
const waiting = (i: number, count: number) => ({
  x: hang(i, count).x + (i % 2 ? -1 : 1) * viewport.w * 0.03,
  y: viewport.h * (0.9 + i * 0.022),
})

const radius = () => (viewport.mobile ? 8 : 11)
/** The pin sits just inside the top edge of the paper. */
const inset = () => radius() * 1.9

export function Wall({ project }: { project: Project }) {
  const id = sceneId(project)
  const prints = project.screens.slice(0, 4)
  const count = prints.length
  const len = START + STEP * count + 0.95
  const rest = START + STEP * count + 0.1

  const frame = useCallback((t: number, el: HTMLElement) => {
    const all = el.querySelectorAll<HTMLElement>('[data-print]')
    all.forEach((print, i) => {
      const to = hang(i, all.length)
      const from = waiting(i, all.length)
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
      Array.from({ length: count }).flatMap((_, i): DotMove[] => {
        const at = START + STEP * i
        const [from, to] = [() => waiting(i, count), () => hang(i, count)]
        return [
          { scene: id, from: at, to: at + GRAB, pose: () => ({ ...from(), r: radius() }), ease: ease.inOutSine, arc: i % 2 ? 0.12 : -0.12 },
          {
            scene: id,
            from: at + GRAB,
            to: at + GRAB + CARRY,
            path: (k): PoseInput => ({ x: lerp(from().x, to().x, k), y: lerp(from().y, to().y, k), r: radius() }),
            ease: ease.inOutSine,
          },
        ]
      }),
    [id, count],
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
      still={() => ({ x: hang(count - 1, count).x, y: hang(count - 1, count).y, r: radius() })}
    >
      {prints.map((screen, i) => (
        <figure key={screen.title} className={css.print} data-print>
          <Print project={project} screen={screen} look={i} />
        </figure>
      ))}
    </World>
  )
}
