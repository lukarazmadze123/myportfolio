'use client'

import { useLayoutEffect, useRef } from 'react'
import { Drawn } from '@/components/Drawn'
import { projects } from '@/content/projects'
import { director } from '@/engine/director'
import { dot } from '@/engine/dot'
import { ink, NIGHT, ORANGE } from '@/engine/ink'
import { onTick } from '@/engine/loop'
import { ease, unlerp } from '@/engine/math'
import { rehearse } from '@/engine/rehearse'
import { composeStill } from '@/engine/still'
import { useScene } from '@/engine/useScene'
import { viewport } from '@/engine/viewport'
import css from './About.module.css'
import { DAWN_INK, DAY, drawCity, DUSK_INK, flood, moon, setDawn, skyColor, sun } from './draw'
import { planCity, type City } from './plan'

const LEN = 3.4
const REST = 1.4
/** The night of the last project becomes the dawn over Tbilisi. */
const before = projects[projects.length - 1].world

export function About() {
  const canvas = useRef<HTMLCanvasElement>(null)

  const ref = useScene({
    id: 'about',
    len: LEN,
    rest: REST,
    build({ tl, all, q }) {
      // The sentence is built from both banks and meets in the middle.
      const [left, right] = all('[data-half]')
      tl.fromTo(left, { xPercent: -46 }, { xPercent: 0, duration: 0.5, ease: 'power3.out' }, 0.72)
      tl.fromTo(right, { xPercent: 46 }, { xPercent: 0, duration: 0.5, ease: 'power3.out' }, 0.72)
      tl.fromTo([left, right], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.16 }, 0.74)
      tl.fromTo(q('[data-copy]'), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.16 }, 1.12)
    },
    moves: () => [
      { scene: 'about', from: 0.02, to: 0.3, pose: moon, ease: ease.outQuad, arc: -0.2 },
      { scene: 'about', from: 0.34, to: DAY.sunrise[0], pose: () => sun(director.time('about')), ease: ease.inOutSine, arc: 0.08 },
      { scene: 'about', from: DAY.sunrise[0], to: DAY.flood[0], path: () => sun(director.time('about')), ease: ease.linear },
      { scene: 'about', from: DAY.flood[0], to: DAY.flood[1], path: flood, ease: ease.linear },
    ],
  })

  useLayoutEffect(() => {
    const el = ref.current!
    const picture = canvas.current!
    const air = el.querySelector<HTMLElement>('[data-air]')!
    const ctx = picture.getContext('2d')!
    let city: City | null = null
    setDawn(before.paper)

    const draw = (t: number) => {
      const ratio = Math.min(window.devicePixelRatio || 1, viewport.mobile ? 2 : 1.5)
      const [w, h] = [Math.round(viewport.w * ratio), Math.round(viewport.h * ratio)]
      if (picture.width !== w || picture.height !== h) {
        picture.width = w
        picture.height = h
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      drawCity(ctx, (city ??= planCity()), t)
      air.style.backgroundColor = skyColor(t)
      air.style.color = t < DAWN_INK || t > DUSK_INK ? '#efe8dc' : '#060505'
    }
    if (viewport.still) return composeStill(el, () => draw(REST), () => sun(REST))

    const previous = el.previousElementSibling?.querySelector<HTMLElement>('[data-ground]')
    let last = -1
    const untick = onTick('dom', () => {
      const y = director.y
      const on = y > director.at('about', 0) && y < director.at('about', LEN) + viewport.h * 0.4
      picture.style.visibility = air.style.visibility = on ? 'visible' : 'hidden'
      const t = on ? director.time('about') : -1
      if (t === last && !on) return
      last = t
      // The last project and the town are one tall page: one leaves at the top while the other comes up.
      const lift = ease.inOutSine(unlerp(0, DAY.rise[1] * 0.92, Math.max(0, t)))
      if (previous) previous.style.transform = on || y > director.at('about', LEN) ? `translateY(${(-lift * 100).toFixed(2)}%)` : ''
      if (!on) return
      air.style.transform = lift < 1 ? `translateY(calc(${((1 - lift) * 100).toFixed(2)}% - 2px))` : ''
      draw(t)
      if (t < DAWN_INK) ink.cover(before)
      // The bar of the browser takes the colour of the sky in steps, not in every frame.
      else ink.cover({ ink: t < DUSK_INK ? ORANGE.ink : NIGHT.ink, paper: skyColor(Math.round(t * 12) / 12) })
      if (t > DAY.flood[0]) ink.cover(ORANGE, dot.pose)
    })
    const forget = rehearse([...el.querySelectorAll<HTMLElement>('.stage')], [{ play: () => draw(REST) }, { play: () => draw(2.4) }])
    return () => {
      untick()
      forget()
    }
  }, [ref])

  return (
    <section
      className="scene"
      id="about"
      data-scene="about"
      ref={ref}
      style={{ '--len': LEN, '--len-m': 2.8, '--lap': 0.6, '--lap-m': 0.5 } as React.CSSProperties}
    >
      <div className={`stage ${css.sky}`}>
        <div className={css.air} data-air>
          <Drawn name="about" />
          <div className={css.text} data-text>
            <h2 className={css.title}>
              <span data-half>Good design </span>
              <span data-half>builds bridges.</span>
            </h2>
            <p className={css.copy} data-copy>
              I’m Luka Razmadze, a web developer, graphic designer and prompt engineer based in Tbilisi, Georgia. I love
              turning ideas into meaningful digital experiences.
            </p>
          </div>
        </div>
      </div>
      <div className={`stage ${css.city}`} data-town aria-hidden="true">
        <canvas className={css.canvas} ref={canvas} />
      </div>
    </section>
  )
}
