'use client'

import { useLayoutEffect } from 'react'
import { Portrait } from '@/components/Portrait'
import { director } from '@/engine/director'
import { dot } from '@/engine/dot'
import { anchorHead, behindSill, head, headRest, headTrack, standing } from '@/engine/head'
import { onTick } from '@/engine/loop'
import { clamp, ease } from '@/engine/math'
import { goTo } from '@/engine/navigate'
import { disc } from '@/engine/roles'
import { useScene } from '@/engine/useScene'
import { viewport } from '@/engine/viewport'
import css from './Opening.module.css'

/** The wall goes with the finger for this long and has come to rest when the scene is over, one screen further up. */
const PAN = { loose: 0.75, rest: 1.25 }
const slide = (u: number) => {
  const t = u * PAN.rest
  if (t < PAN.loose) return t
  const rest = PAN.rest - PAN.loose
  const v = (t - PAN.loose) / rest
  return PAN.loose + rest * (v - (v * v) / 2)
}

export function Opening() {
  const ref = useScene({
    id: 'opening',
    len: 1.6,
    rest: 0,
    build({ tl, all }) {
      tl.to(all('[data-foot] a'), { pointerEvents: 'none', duration: 0.001 }, 0.3)
    },
    moves: ({ mobile }) =>
      mobile
        ? [
            // On a phone the period stands above him, so it climbs over the crown before it goes behind.
            { scene: 'opening', from: 0.08, to: 0.5, pose: () => ({ x: viewport.w * 0.86, y: viewport.h * 0.2, r: 13 }), ease: ease.inOutSine, arc: 0.22 },
            { scene: 'opening', from: 0.5, to: 1.25, pose: disc, ease: ease.inQuad, easeR: ease.outCubic, swap: 0.02, arc: -0.1 },
          ]
        : // It grows faster than it goes, so its edge comes out around his hair before the rest is behind him.
          [{ scene: 'opening', from: 0.1, to: 1.2, pose: disc, ease: ease.inOutSine, easeR: (u) => ease.inOutSine(clamp(u * 1.25)), swap: 0.02, arc: 0.14 }],
    head: (mobile) => [
      { scene: 'opening', from: 0, to: PAN.rest, set: { pan: 1 }, ease: slide },
      { scene: 'opening', from: 0.06, to: 1.25, set: mobile ? { yaw: -0.06, ...behindSill(0.5, 0.8) } : { yaw: -0.05, ...standing(0.68, 1.24) }, ease: ease.inOutSine },
      { scene: 'opening', from: 0.5, to: 1.25, set: { rim: 0.5 }, ease: ease.inQuad },
    ],
  })

  useLayoutEffect(() => {
    if (viewport.still) return
    const root = ref.current!
    const parts = [...root.querySelectorAll<HTMLElement>('[data-painted]')]
    const words = root.querySelector<HTMLElement>('h1')!
    const slot = root.querySelector<HTMLElement>('[data-period]')!
    /** How far the words have been moved, in pixels. */
    let moved = 0
    // Where the full stop is before anything moves. Asking for it every frame would be one frame late.
    const stop = { x: 0, y: 0, r: 0 }
    const measure = () => {
      const top = root.querySelector('.stage')!.getBoundingClientRect().top
      const box = (el: HTMLElement) => el.getBoundingClientRect()
      const right = Math.max(...[...words.querySelectorAll<HTMLElement>('[data-line]')].map((line) => box(line).right))
      const b = box(slot)
      Object.assign(stop, { x: b.left + b.width / 2, y: b.top + b.height / 2 - top + moved, r: b.width / 2 })
      anchorHead({ right, bottom: box(words).bottom - top + moved, floor: viewport.h - viewport.sill })
      headTrack.setInitial(headRest(viewport.mobile))
    }
    // What is painted on the wall moves with the wall.
    const untick = onTick('dom', () => {
      const next = head.pan * viewport.h
      if (next === moved) return
      moved = next
      for (const part of parts) part.style.transform = next ? `translate3d(0, ${-next.toFixed(2)}px, 0)` : ''
    })
    measure()
    const unwatch = director.onMeasure(measure)
    void document.fonts.ready.then(measure)
    const drop = dot.setOrigin(() => ({ ...stop, y: stop.y - head.pan * viewport.h }))
    return () => {
      unwatch()
      untick()
      drop()
    }
  }, [ref])

  return (
    <section
      className="scene"
      id="opening"
      data-scene="opening"
      ref={ref}
      style={{ '--len': 1.6, '--len-m': 1.25 } as React.CSSProperties}
    >
      <div className={`stage ${css.back}`}>
        <h1 className={css.headline} data-painted>
          <span className="sr-only">Digital craft. Built with intent.</span>
          <span aria-hidden="true">
            <span className={css.line} data-line>
              Digital craft.
            </span>
            <span className={css.line} data-line>
              Built with
            </span>
            <span className={css.row}>
              <span className={css.line} data-line data-word="intent">
                intent
              </span>
              <span className={css.period} data-period />
            </span>
          </span>
        </h1>
        <Portrait name="opening" className={css.portrait} />
      </div>
      <div className={`stage ${css.front}`}>
        <div className={css.sill} data-ledge>
          <div className={css.foot} data-foot data-painted>
            <p className={css.copy}>
              I’m a web developer, graphic designer and prompt engineer. I bring code, visual identity and practical AI
              workflows together to build fast, thoughtful digital experiences.
            </p>
            <div className={css.actions}>
              <a className="button" href="#work" onClick={(e) => goTo('work', e)}>
                See the work
              </a>
              <a className="link" href="#contact" onClick={(e) => goTo('contact', e)}>
                Get in touch
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
