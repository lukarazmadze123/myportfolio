'use client'

import { useLayoutEffect } from 'react'
import { director } from '@/engine/director'
import { headUnit, project } from '@/engine/head'
import { onTick } from '@/engine/loop'
import { clamp, ease, lerp, unlerp } from '@/engine/math'
import { compass, compassCircle, FACE, lamp, orbit, pen, printed } from '@/engine/roles'
import { useScene } from '@/engine/useScene'
import { viewport } from '@/engine/viewport'
import css from './Disciplines.module.css'

const LEN = 4.1

const DISCIPLINES = [
  { name: 'Prompt engineering', line: 'Practical AI workflows for real-world use.', at: 0.42 },
  { name: 'Graphic design', line: 'Visual identities that resonate.', at: 1.62 },
  { name: 'Web development', line: 'Fast, scalable and accessible web solutions.', at: 2.5 },
]

/** Heights the blueprint measures, from the scan itself. */
const LEVELS = [
  { id: 'crown', y: FACE.crown },
  { id: 'hairline', y: FACE.hairline },
  { id: 'brow', y: FACE.brow },
  { id: 'nose', y: FACE.noseBase },
  { id: 'chin', y: FACE.chin },
]

const TURN = Math.PI * 2
const DRAW = { circle: [1.96, 2.28], plumb: [2.3, 2.45] }
const LEAVE = { from: 0.4, to: 0.94 }
const SETTLE = { from: 1.2, to: 1.64 }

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

      const leave = 3.36
      tl.to([q('[data-one]'), names[2], lines[2]], { yPercent: -112, duration: 0.16, ease: 'power2.in', stagger: 0.02 }, leave - 0.1)

      tl.to(q('[data-guides]'), { autoAlpha: 0, duration: 0.18 }, 2.6)
    },
    moves: ({ mobile }) => {
      const R = mobile ? 0.48 : 0.98
      const size = mobile ? 9 : 14
      // From the disc it slips out to his left, or on a phone up over the crown.
      const start = -Math.PI * (mobile ? 0.94 : 0.62)
      // On its way back into the ring it stays below the copy, which stands beside him on a wide screen.
      const back = -Math.PI * (mobile ? 0.5 : 0.27)
      return [
        { scene: 'disciplines', from: 0.2, to: LEAVE.from, pose: () => orbit(start, R, 0.14, size), ease: ease.outCubic, easeR: mobile ? ease.inQuad : ease.linear, arc: mobile ? 0 : -0.1, swap: 0.96 },
        {
          // Once around him; the marble comes off in its wake.
          scene: 'disciplines',
          from: LEAVE.from,
          to: LEAVE.to,
          ease: ease.linear,
          path: (t) => orbit(start + t * TURN * 0.94, lerp(R, R * 1.1, Math.sin(Math.PI * t)), lerp(0.14, 0.02, t), size),
        },
        { scene: 'disciplines', from: LEAVE.to, to: 1.06, pose: printed, ease: ease.inOutSine, arc: 0.2 },
        { scene: 'disciplines', from: 1.14, to: 1.34, pose: () => orbit(back, R * 1.1, 0.12, size), ease: ease.inOutSine, arc: mobile ? 0.2 : 0.16 },
        {
          scene: 'disciplines',
          from: 1.34,
          to: 1.58,
          ease: ease.linear,
          path: (t) => orbit(lerp(back, Math.PI * 0.34, t), lerp(R * 1.1, R * 0.9, t), 0.12, size),
        },
        { scene: 'disciplines', from: 1.58, to: 1.7, pose: pen, ease: ease.inOutSine, arc: 0.12 },
        { scene: 'disciplines', from: 1.84, to: DRAW.circle[0], pose: () => compass(0), ease: ease.inOutSine, arc: -0.25 },
        { scene: 'disciplines', from: DRAW.circle[0], to: DRAW.circle[1], path: compass, ease: ease.linear },
        { scene: 'disciplines', from: DRAW.plumb[0], to: DRAW.plumb[1], pose: () => compass(0.5), ease: ease.linear },
        { scene: 'disciplines', from: 2.5, to: 2.8, pose: () => lamp((director.time('disciplines') - 2.75) / 0.55), ease: ease.inOutSine, arc: 0.18 },
        // It leaves the lamp behind and gets ready to become a world.
        { scene: 'disciplines', from: 3.32, to: 3.5, pose: () => ({ x: viewport.w * 0.5, y: viewport.h * 0.5, r: mobile ? 11 : 15 }), ease: ease.inOutSine, arc: -0.12 },
      ]
    },
    head: (mobile) => [
      { scene: 'disciplines', from: 0.18, to: 0.42, set: { rim: 0 } },
      { scene: 'disciplines', from: 0.3, to: 0.4, set: { glyphs: 1 }, ease: ease.linear },
      { scene: 'disciplines', from: LEAVE.from, to: LEAVE.to, set: { breakup: 1, leave: 1 }, ease: ease.linear },
      { scene: 'disciplines', from: LEAVE.to, to: 1.2, set: { yaw: 0.24 }, ease: ease.inOutSine },
      { scene: 'disciplines', from: SETTLE.from, to: SETTLE.to, set: { settle: 1 }, ease: ease.linear },
      { scene: 'disciplines', from: 1.26, to: 1.6, set: { yaw: -0.2, ...(mobile ? {} : { x: 0.7, h: 1.18 }) }, ease: ease.inOutSine },
      { scene: 'disciplines', from: 1.64, to: 1.84, set: { shrink: 1 }, ease: ease.inOutSine },
      { scene: 'disciplines', from: 1.66, to: 2.02, set: { cage: 1 }, ease: ease.linear },
      { scene: 'disciplines', from: 1.62, to: 1.96, set: { yaw: -Math.PI / 2, x: mobile ? 0.53 : 0.7, h: mobile ? 0.68 : 1.12, pitch: 0 }, ease: ease.inOutSine },
      { scene: 'disciplines', from: 2.46, to: 2.98, set: { fill: 1 }, ease: ease.linear },
      { scene: 'disciplines', from: 2.5, to: 2.75, set: { glyphs: 0 }, ease: ease.linear },
      { scene: 'disciplines', from: 2.48, to: 3.05, set: { yaw: -0.42, x: mobile ? 0.5 : 0.69, h: mobile ? 0.8 : 1.28 }, ease: ease.inOutSine },
      { scene: 'disciplines', from: 2.5, to: 2.8, set: { lamp: 1, cone: 34, ax: 0, ay: 0.06, az: 0.2, key: 0.5, fillLight: 0.03 }, ease: ease.inOutSine },
    ],
  })

  // The guides hang on the head itself, so they stay true while it moves.
  useLayoutEffect(() => {
    if (viewport.still) return
    const root = ref.current!
    const svg = root.querySelector<SVGSVGElement>('[data-guides]')!
    const circle = root.querySelector<SVGCircleElement>('[data-compass]')!
    const plumb = root.querySelector<SVGLineElement>('[data-plumb]')!
    const levels = [...root.querySelectorAll<SVGLineElement>('[data-level]')]
    const set = (el: Element, attrs: Record<string, number>) => {
      for (const key in attrs) el.setAttribute(key, attrs[key].toFixed(2))
    }
    return onTick('dom', () => {
      const t = director.time('disciplines')
      const on = t > 1.9 && t < 2.8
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
      style={{ '--len': LEN, '--len-m': 3.1 } as React.CSSProperties}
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
          <img src="/stills/disciplines.webp" alt="" width={1400} height={1400} loading="lazy" decoding="async" />
        </picture>
        <div className={css.text}>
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

