'use client'

import Link from 'next/link'
import { useLayoutEffect, useRef } from 'react'
import { Portrait } from '@/components/Portrait'
import { site } from '@/config/site'
import { projects } from '@/content/projects'
import { director } from '@/engine/director'
import { behindSill, standing } from '@/engine/head'
import { onTick, remeasure } from '@/engine/loop'
import { ease } from '@/engine/math'
import { goTo } from '@/engine/navigate'
import { useScene } from '@/engine/useScene'
import { viewport } from '@/engine/viewport'
import { post, useSent } from './contact/post'
import css from './End.module.css'
import wall from './Opening.module.css'

const LEN = 1.3
/** The brick starts to give way while the form leaves at the top. */
const GATHER = [0.16, 1.16] as const
/**
 * The same wall late in the day: the sun is low, and he has turned a little towards the visitor. The links of the
 * header stand in this light. With more of it they would be hard to read.
 */
const LATE = { yaw: -0.74, pitch: 0.02, sun: 0.72, sky: 0.9, lamp: 0, rim: 0, sx: -1.02, sy: 0.2, dusk: 1 }
/** How far the wall has gone up by then, in screens. The lists stand in the shade under the window like this. */
const PAN = 1.15

const WORDS = { usual: ['Made in', 'Tbilisi'], sent: ['Thank', 'you'] }

/** Where the last full stop belongs, on the stage. */
const stop = { x: 0, y: 0, r: 10 }

/**
 * The last picture: the ground gathers itself and becomes the full stop on the wall of the first scene.
 * After a letter the wall says thank you.
 */
export function End() {
  const sent = useSent()
  const board = useRef<HTMLDivElement>(null)
  const ref = useScene({
    id: 'end',
    len: LEN,
    rest: LEN,
    // It begins under the form, which is still what the visitor sees.
    lead: -0.5,
    moves: () => [{ scene: 'end', from: GATHER[0], to: GATHER[1], pose: () => ({ ...stop }), ease: ease.inOutSine, easeR: ease.inOutSine }],
    head: (mobile) => [
      {
        scene: 'end',
        from: 0,
        to: 0.04,
        set: {
          ...LATE,
          pan: PAN,
          ...(mobile ? behindSill(0.47, 0.9, () => board.current?.offsetHeight ?? viewport.sill, () => stop.y + 12) : standing(0.74, 1.24)),
        },
      },
    ],
  })

  useLayoutEffect(() => {
    if (viewport.still) return
    const root = ref.current!
    const slot = root.querySelector<HTMLElement>('[data-period]')!
    const measure = () => {
      // The wall inside the letters is the wall around them.
      root.style.setProperty('--up', `${PAN * viewport.h}px`)
      const top = root.querySelector('.stage')!.getBoundingClientRect().top
      const b = slot.getBoundingClientRect()
      Object.assign(stop, { x: b.left + b.width / 2, y: b.top + b.height / 2 - top, r: b.width / 2 })
    }
    measure()
    remeasure()
    void document.fonts.ready.then(measure)
    return director.onMeasure(measure)
  }, [ref, sent])

  // Whoever scrolls back up writes a new letter, and the wall says what it always says.
  useLayoutEffect(() => {
    if (!sent) return
    let read = false
    const untick = onTick('dom', () => {
      if (director.y > director.at('end', 0.5)) read = true
      else if (read && director.y < director.at('end', 0.1)) post.set(false)
    })
    return () => {
      untick()
    }
  }, [sent])
  useLayoutEffect(() => () => post.set(false), [])

  const lines = sent ? WORDS.sent : WORDS.usual
  return (
    <section className={`scene ${css.end}`} id="end" data-scene="end" ref={ref} aria-label="End of the page" style={{ '--len': LEN } as React.CSSProperties}>
      <div className={`stage ${wall.back}`}>
        <p className={`${wall.headline} ${css.words}`}>
          <span className="sr-only">{lines.join(' ')}.</span>
          <span aria-hidden="true">
            {lines.map((line, i) => (
              <span key={i} className={wall.row}>
                <span className={wall.line}>{line}</span>
                {i === lines.length - 1 && <span className={wall.period} data-period />}
              </span>
            ))}
          </span>
        </p>
        <Portrait name="end" className={wall.portrait} />
      </div>
      <div className={`stage ${wall.front}`}>
        <footer className={`${css.board} ledge`} ref={board}>
          <div className={css.note} role="status">
            {sent && (
              <>
                <p>Your message is on its way to me.</p>
                <a className="link" href="#contact" onClick={(e) => goTo('contact', e)}>
                  Write another one
                </a>
              </>
            )}
          </div>
          <div className={css.lists}>
            <div>
              <h2>Contact</h2>
              <a href={`mailto:${site.email}`}>Email</a>
              <a href={site.linkedin.href} rel="me noopener" target="_blank">
                LinkedIn
              </a>
            </div>
            <nav aria-label="Case studies">
              <h2>Case studies</h2>
              {projects.map(({ slug, name }) => (
                <Link key={slug} href={`/work/${slug}`}>
                  {name}
                </Link>
              ))}
            </nav>
          </div>
          <p className={css.last}>
            <span suppressHydrationWarning>
              © {new Date().getFullYear()} {site.name}
            </span>
            <Link href="/credits">Credits</Link>
            <a href="#opening" onClick={(e) => goTo('opening', e)}>
              Back to the top
            </a>
          </p>
        </footer>
      </div>
    </section>
  )
}
