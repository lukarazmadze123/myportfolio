'use client'

import { useLayoutEffect } from 'react'
import { director } from '@/engine/director'
import { behindSill, CROWN, headUnit, project, standing } from '@/engine/head'
import { onTick } from '@/engine/loop'
import { clamp, ease, lerp, unlerp } from '@/engine/math'
import { compass, compassCircle, FACE, lamp, orbit, pen, seated, words } from '@/engine/roles'
import { set } from '@/engine/set'
import { useScene } from '@/engine/useScene'
import { viewport } from '@/engine/viewport'
import css from './Disciplines.module.css'

/** The things take their time: every moment after them is written as it was, and this much later. */
const LATER = 0.62
const LEN = 4.1 + LATER

const DISCIPLINES = [
  { name: 'Prompt engineering', line: 'Practical AI workflows for real-world use.', at: 0.42 },
  { name: 'Graphic design', line: 'Visual identities that resonate.', at: 1.62 + LATER },
  { name: 'Web development', line: 'Fast, scalable and accessible web solutions.', at: 2.5 + LATER },
]

/** Heights the blueprint measures, from the bust itself. */
const LEVELS = [
  { id: 'crown', y: FACE.crown },
  { id: 'hairline', y: FACE.hairline },
  { id: 'brow', y: FACE.brow },
  { id: 'nose', y: FACE.noseBase },
  { id: 'chin', y: FACE.chin },
]

const TURN = Math.PI * 2
const DRAW = { circle: [1.96 + LATER, 2.28 + LATER], plumb: [2.3 + LATER, 2.45 + LATER] }
/** The marble breaks off in the wake of the dot, and he is made of other things. */
const BREAK = { from: 0.4, to: 0.94 }
/** They fly off and find their order on the wall. */
const LEAVE = { from: 1.2, to: 1.6 }
/** And come home. */
const SETTLE = { from: 1.24 + LATER, to: 1.64 + LATER }

export function Disciplines() {
  const ref = useScene({
    id: 'disciplines',
    len: LEN,
    rest: 0.3,
    build({ tl, q, all }) {
      const names = all('[data-name]')
      const lines = all('[data-line]')

      tl.fromTo(q('[data-one]'), { yPercent: 112 }, { yPercent: 0, duration: 0.2, ease: 'power3.out' }, 0.02)
      tl.fromTo(q('[data-three]'), { yPercent: 112 }, { yPercent: 0, duration: 0.2, ease: 'power3.out' }, 0.07)

      // The second half of the sentence keeps changing: three disciplines, then each of them.
      const roll = (out: HTMLElement[], into: HTMLElement[], at: number) => {
        tl.to(out, { yPercent: -112, duration: 0.15, ease: 'power2.inOut' }, at)
        tl.fromTo(into, { yPercent: 112 }, { yPercent: 0, duration: 0.15, ease: 'power2.inOut' }, at)
      }
      DISCIPLINES.forEach(({ at }, i) => {
        roll(i ? [names[i - 1], lines[i - 1]] : [q('[data-three]')], [names[i], lines[i]], at)
      })

      const leave = 3.36 + LATER
      tl.to([q('[data-one]'), names[2], lines[2]], { yPercent: -112, duration: 0.16, ease: 'power2.in', stagger: 0.02 }, leave - 0.1)

      tl.to(q('[data-guides]'), { autoAlpha: 0, duration: 0.18 }, 2.6 + LATER)
    },
    moves: ({ mobile }) => {
      const R = mobile ? 0.48 : 0.98
      const size = mobile ? 9 : 14
      // From the disc it slips out to his left, or on a phone up over the crown.
      const start = -Math.PI * (mobile ? 0.94 : 0.62)
      // On its way back into the ring it stays below the copy, which stands beside him on a wide screen.
      const back = -Math.PI * (mobile ? 0.5 : 0.27)
      return [
        { scene: 'disciplines', from: 0.2, to: BREAK.from, pose: () => orbit(start, R, 0.14, size), ease: ease.outCubic, easeR: mobile ? ease.inQuad : ease.linear, arc: mobile ? 0 : -0.1, swap: 0.96 },
        {
          // Once around him; the marble comes off in its wake.
          scene: 'disciplines',
          from: BREAK.from,
          to: BREAK.to,
          ease: ease.linear,
          path: (t) => orbit(start + t * TURN * 0.94, lerp(R, R * 1.1, Math.sin(Math.PI * t)), lerp(0.14, 0.02, t), size),
        },
        // One seat among the things is free.
        { scene: 'disciplines', from: LEAVE.from + 0.08, to: LEAVE.to, pose: seated, ease: ease.inOutSine, arc: 0.2 },
        { scene: 'disciplines', from: 1.2 + LATER, to: 1.36 + LATER, pose: () => orbit(back, R * 1.1, 0.12, size), ease: ease.inOutSine, arc: mobile ? 0.2 : 0.16 },
        {
          scene: 'disciplines',
          from: 1.36 + LATER,
          to: 1.58 + LATER,
          ease: ease.linear,
          path: (t) => orbit(lerp(back, Math.PI * 0.34, t), lerp(R * 1.1, R * 0.9, t), 0.12, size),
        },
        { scene: 'disciplines', from: 1.58 + LATER, to: 1.7 + LATER, pose: pen, ease: ease.inOutSine, arc: 0.12 },
        { scene: 'disciplines', from: 1.84 + LATER, to: DRAW.circle[0], pose: () => compass(0), ease: ease.inOutSine, arc: -0.25 },
        { scene: 'disciplines', from: DRAW.circle[0], to: DRAW.circle[1], path: compass, ease: ease.linear },
        { scene: 'disciplines', from: DRAW.plumb[0], to: DRAW.plumb[1], pose: () => compass(0.5), ease: ease.linear },
        { scene: 'disciplines', from: 2.5 + LATER, to: 2.8 + LATER, pose: () => lamp((director.time('disciplines') - 2.75 - LATER) / 0.55), ease: ease.inOutSine, arc: 0.18 },
        // It leaves the lamp behind and gets ready to become a world.
        { scene: 'disciplines', from: 3.32 + LATER, to: 3.5 + LATER, pose: () => ({ x: viewport.w * 0.5, y: viewport.h * 0.5, r: mobile ? 11 : 15 }), ease: ease.inOutSine, arc: -0.12 },
      ]
    },
    head: (mobile) => {
      // His shoulders always end at the lower edge of the screen, or behind the parapet of a phone.
      const stand = mobile ? behindSill : standing
      /** The same, with room above him for the town of things on his hair. */
      const crowned = (x: number, h: number) => (mobile ? behindSill(x, h, undefined, undefined, CROWN.town) : standing(x, h, CROWN.town))
      return [
        { scene: 'disciplines', from: 0.18, to: 0.42, set: { rim: 0 } },
        // He steps back a little: the things on his hair need room above him.
        { scene: 'disciplines', from: 0.12, to: 0.56, set: crowned(mobile ? 0.5 : 0.725, mobile ? 0.7 : 1.06), ease: ease.inOutSine },
        { scene: 'disciplines', from: 0.3, to: 0.4, set: { things: 1 }, ease: ease.linear },
        { scene: 'disciplines', from: BREAK.from, to: BREAK.to, set: { breakup: 1 }, ease: ease.linear },
        { scene: 'disciplines', from: LEAVE.from, to: LEAVE.to, set: { leave: 1 }, ease: ease.linear },
        { scene: 'disciplines', from: LEAVE.from, to: LEAVE.to, set: { yaw: 0.24 }, ease: ease.inOutSine },
        { scene: 'disciplines', from: SETTLE.from, to: SETTLE.to, set: { settle: 1 }, ease: ease.linear },
        { scene: 'disciplines', from: 1.3 + LATER, to: 1.6 + LATER, set: { yaw: -0.2, ...crowned(mobile ? 0.5 : 0.7, mobile ? 0.74 : 1.18) }, ease: ease.inOutSine },
        // The sun goes down. A drawing needs no other light than its own lines.
        { scene: 'disciplines', from: 1.5 + LATER, to: 1.9 + LATER, set: { sun: 0, sky: 0.42 }, ease: ease.inOutSine },
        { scene: 'disciplines', from: 1.64 + LATER, to: 1.84 + LATER, set: { shrink: 1 }, ease: ease.inOutSine },
        { scene: 'disciplines', from: 1.66 + LATER, to: 2.02 + LATER, set: { cage: 1 }, ease: ease.linear },
        { scene: 'disciplines', from: 1.62 + LATER, to: 1.96 + LATER, set: { yaw: -Math.PI / 2, pitch: 0, ...(mobile ? stand(0.45, 0.64) : stand(0.7, 1.12)) }, ease: ease.inOutSine },
        { scene: 'disciplines', from: 2.46 + LATER, to: 2.98 + LATER, set: { fill: 1 }, ease: ease.linear },
        { scene: 'disciplines', from: 2.5 + LATER, to: 2.75 + LATER, set: { things: 0 }, ease: ease.linear },
        { scene: 'disciplines', from: 2.48 + LATER, to: 3.05 + LATER, set: { yaw: -0.42, ...(mobile ? stand(0.46, 0.8) : stand(0.69, 1.28)) }, ease: ease.inOutSine },
        { scene: 'disciplines', from: 2.5 + LATER, to: 2.8 + LATER, set: { lamp: 1 }, ease: ease.inOutSine },
      ]
    },
  })

  // The collection on the wall leaves room for the words.
  useLayoutEffect(() => {
    if (viewport.still) return
    const root = ref.current!
    const text = root.querySelector<HTMLElement>('[data-words]')!
    const lines = [root.querySelector<HTMLElement>('[data-one]')!, ...root.querySelectorAll<HTMLElement>('[data-name], [data-line]')]
    const measure = () => {
      const top = root.querySelector('.stage')!.getBoundingClientRect().top
      const box = text.getBoundingClientRect()
      Object.assign(words, { left: box.left, right: box.left + Math.max(...lines.map((line) => line.firstChild!.parentElement!.scrollWidth)) + 48, top: box.top - top - 8, bottom: box.bottom - top + 8 })
    }
    measure()
    const unwatch = director.onMeasure(measure)
    void document.fonts.ready.then(measure)
    return unwatch
  }, [ref])

  // The guides hang on the head itself, so they stay true while it moves.
  useLayoutEffect(() => {
    if (viewport.still) return
    const root = ref.current!
    const svg = root.querySelector<SVGSVGElement>('[data-guides]')!
    const circle = root.querySelector<SVGCircleElement>('[data-compass]')!
    const plumb = root.querySelector<SVGLineElement>('[data-plumb]')!
    const levels = [...root.querySelectorAll<SVGLineElement>('[data-level]')]
    return onTick('dom', () => {
      const t = director.time('disciplines')
      const on = t > 1.9 + LATER && t < 2.8 + LATER
      svg.style.display = on ? 'block' : 'none'
      if (!on) return
      const c = compassCircle()
      const u = headUnit()
      // Compass first, then the plumb line, then every level the plumb line passes.
      const round = unlerp(DRAW.circle[0], DRAW.circle[1], t)
      const down = unlerp(DRAW.plumb[0], DRAW.plumb[1], t)
      set(circle, { cx: c.x, cy: c.y, r: c.r })
      circle.style.strokeDasharray = `${round} 1`
      circle.style.transform = `rotate(-90deg)`
      circle.style.transformOrigin = `${c.x}px ${c.y}px`
      set(plumb, { x1: c.x, x2: c.x, y1: c.y - c.r, y2: c.y - c.r + 2 * c.r * down })
      LEVELS.forEach(({ y }, i) => {
        const p = project(0, y, FACE.circle.z)
        const passed = (p.y - (c.y - c.r)) / (2 * c.r)
        const open = ease.outCubic(clamp((down - passed) / 0.22))
        const half = (Math.sqrt(Math.max(0, c.r ** 2 - (p.y - c.y) ** 2)) + u * 0.16) * open
        set(levels[i], { x1: c.x - half, x2: c.x + half, y1: p.y, y2: p.y })
        levels[i].style.visibility = open > 0 ? 'visible' : 'hidden'
      })
    })
  }, [ref])

  return (
    <section
      className="scene"
      id="disciplines"
      data-scene="disciplines"
      ref={ref}
      style={{ '--len': LEN, '--len-m': 3.6 } as React.CSSProperties}
    >
      <div className={`stage ${css.stage}`}>
        <svg className={css.guides} data-guides aria-hidden="true">
          <circle data-compass pathLength={1} />
          <line data-plumb />
          {LEVELS.map(({ id }) => (
            <line key={id} data-level />
          ))}
        </svg>
        {/* Without motion: one head in all three states. */}
        <picture className={css.three}>
          <source media="(max-aspect-ratio: 1/1)" srcSet="/stills/disciplines-narrow.webp" />
          <img src="/stills/disciplines-wide.webp" alt="" loading="lazy" decoding="async" />
        </picture>
        <div className={css.text} data-words data-ledge>
          <h2 className={css.title}>
            <span className={css.mask}>
              <span data-one>One practice.</span>
            </span>{' '}
            <span className={css.mask}>
              <span data-three>
                Three disciplines<span className={css.end}>.</span>
              </span>
            </span>
          </h2>
          <ul className={css.list}>
            {DISCIPLINES.map(({ name, line }) => (
              <li key={name} className={css.item}>
                <h3 className={css.mask}>
                  <span data-name>{name}</span>
                </h3>
                <p className={css.mask}>
                  <span data-line>{line}</span>
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

