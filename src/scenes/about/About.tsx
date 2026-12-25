'use client'

import { useLayoutEffect } from 'react'
import { projects } from '@/content/projects'
import { director } from '@/engine/director'
import { dot } from '@/engine/dot'
import { BRICK, ink } from '@/engine/ink'
import { bring } from '@/engine/lines'
import { onTick } from '@/engine/loop'
import { ease, unlerp } from '@/engine/math'
import { rehearse } from '@/engine/rehearse'
import { composeStill } from '@/engine/still'
import { useScene } from '@/engine/useScene'
import { viewport } from '@/engine/viewport'
import { Dusk } from '@/gl/dusk'
import css from './About.module.css'
import { EVENING, eveningAt, flood, lifted, setWords, sun, town } from './evening'

const LEN = 3.4
const REST = 1.4
/** The night of the last project goes on as the evening over Tbilisi. */
const before = projects[projects.length - 1].world
const top = [1, 3, 5].map((i) => parseInt(before.paper.slice(i, i + 2), 16) / 255) as [number, number, number]

/** Stays when the visitor reads a case study and comes back. */
let dusk: Dusk | null = null

export function About() {
  const ref = useScene({
    id: 'about',
    len: LEN,
    rest: REST,
    build({ tl, all, q }) {
      // The sentence is built like a bridge: its halves start from both banks and meet at the tower.
      const [left, right] = all('[data-half]')
      tl.fromTo(left, { xPercent: -112 }, { xPercent: 0, duration: 0.52, ease: 'power3.out' }, 0.66)
      tl.fromTo(right, { xPercent: 112 }, { xPercent: 0, duration: 0.52, ease: 'power3.out' }, 0.66)
      bring(tl, { parts: [q('[data-copy]')], text: q('[data-copy]'), at: 1.02 })
    },
    moves: () => [
      { scene: 'about', from: 0.04, to: EVENING.sun[0], pose: () => sun(director.time('about')), ease: ease.inOutSine, arc: -0.16 },
      { scene: 'about', from: EVENING.sun[0], to: EVENING.flood[0], path: () => sun(director.time('about')), ease: ease.linear },
      { scene: 'about', from: EVENING.flood[0], to: EVENING.flood[1], path: flood, ease: ease.linear },
    ],
  })

  useLayoutEffect(() => {
    const el = ref.current!
    const air = el.querySelector<HTMLElement>('[data-air]')!
    const front = el.querySelector<HTMLElement>('[data-town]')!
    const band = el.querySelector<HTMLElement>('[data-band]')!
    dusk ??= new Dusk(top)
    const { sky, town: streets } = dusk
    air.prepend(sky)
    front.appendChild(streets)

    let stop = dusk.load()
    let tall = viewport.mobile
    const copy = el.querySelector<HTMLElement>('[data-copy]')!
    const block = copy.offsetParent as HTMLElement
    const measure = () => {
      // The words leave room for the tower, wherever it stands, and the hills leave room for the words.
      el.style.setProperty('--tower', `${town().spire.toFixed(1)}px`)
      const range = document.createRange()
      range.selectNodeContents(copy)
      const lines = [...range.getClientRects()].filter((line) => line.width > 1)
      // Each line may still be on its way up, so only its two ends are taken from where it is.
      const each = copy.offsetHeight / lines.length
      setWords(lines.map(({ left, right }, i) => ({ left, right, bottom: block.offsetTop + copy.offsetTop + (i + 1) * each })))
      if (tall === viewport.mobile) return
      tall = viewport.mobile
      stop()
      stop = dusk!.load()
    }
    const draw = (t: number) => dusk!.draw(eveningAt(t))
    const leave = () => {
      stop()
      sky.remove()
      streets.remove()
    }
    if (viewport.still) {
      const rest = composeStill(
        el,
        () => {
          measure()
          draw(REST)
        },
        () => sun(REST),
      )
      return () => {
        rest()
        leave()
      }
    }

    measure()
    const unwatch = director.onMeasure(measure)
    // The lines are broken anew a moment after the window has changed.
    const broken = new ResizeObserver(measure)
    broken.observe(copy)
    const previous = el.previousElementSibling?.querySelector<HTMLElement>('[data-ground]')
    let last = -1
    // Whether the town is there to be seen. Its people walk on while nobody scrolls.
    let seen = false
    const alive = onTick('gl', () => {
      if (seen) dusk!.live()
    })
    const untick = onTick('dom', () => {
      const y = director.y
      const on = y > director.at('about', 0) && y < director.at('about', LEN) + viewport.h * 0.4
      band.style.visibility = front.style.visibility = air.style.visibility = on ? 'visible' : 'hidden'
      const t = on ? director.time('about') : -1
      seen = on && t < EVENING.flood[1]
      if (t === last && !on) return
      last = t
      // The last project and the evening are one tall page: one leaves at the top while the other comes up.
      const lift = lifted(t)
      if (previous) previous.style.transform = on || y > director.at('about', LEN) ? `translateY(${(-lift * 100).toFixed(2)}%)` : ''
      if (!on) return
      band.style.opacity = (1 - unlerp(0.56, 0.8, t)).toFixed(2)
      air.style.transform = lift < 1 ? `translateY(calc(${((1 - lift) * 100).toFixed(2)}% - 2px))` : ''
      draw(t)
      ink.cover(before)
      if (t > EVENING.flood[0]) ink.cover(BRICK, dot.pose)
    })
    const forget = rehearse([...el.querySelectorAll<HTMLElement>('.stage')], [{ play: () => draw(REST) }, { play: () => draw(2.4) }])
    return () => {
      unwatch()
      broken.disconnect()
      untick()
      alive()
      forget()
      leave()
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
      <div className={`stage ${css.sky}`} style={{ '--night': before.paper } as React.CSSProperties}>
        <div className={css.air} data-air>
          {/* Behind the panes: the evening as a plain picture, for browsers that cannot draw it. */}
          <noscript>
            <picture>
              <source media="(max-aspect-ratio: 1/1)" srcSet="/stills/about-narrow.webp" />
              <img className={css.picture} src="/stills/about-wide.webp" alt="" />
            </picture>
          </noscript>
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
        <div className={css.band} data-band aria-hidden="true" />
      </div>
      <div className={`stage ${css.city}`} data-town aria-hidden="true" />
    </section>
  )
}
