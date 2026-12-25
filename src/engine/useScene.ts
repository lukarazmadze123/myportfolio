'use client'

import { useRef } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import { director } from './director'
import { dot, type DotMove } from './dot'
import { headTrack, type HeadCue } from './head'
import { remeasure } from './loop'
import { measureViewport, TALL, viewport } from './viewport'

gsap.registerPlugin(ScrollTrigger, useGSAP)

export interface SceneContext {
  el: HTMLElement
  mobile: boolean
  /** Scrubbed by scroll. Positions are screens, so `1.2` means "after 1.2 screens". */
  tl: gsap.core.Timeline
  q: (selector: string) => HTMLElement
  all: (selector: string) => HTMLElement[]
}

export interface SceneOptions {
  id: string
  len: number
  rest: number
  /** From when on the header counts it as the current one, in screens before its start. */
  lead?: number
  build?: (ctx: SceneContext) => void | (() => void)
  /** The dot's moves while this scene is on. */
  moves?: (ctx: Omit<SceneContext, 'tl'>) => DotMove[]
  /** What the bust does while this scene is on. */
  head?: (mobile: boolean) => HeadCue[]
}

/** Registers a pinned scene and scrubs its timeline with the page. */
export function useScene({ id, len, rest, lead = 0, build, moves, head }: SceneOptions) {
  const ref = useRef<HTMLElement>(null)

  useGSAP(
    () => {
      // The first thing that runs on the page. Everything after it may ask how large the screen is.
      measureViewport()
      const el = ref.current!
      const release = director.register(id, el, len, rest, lead * viewport.h)
      const q = (selector: string) => {
        const hit = el.querySelector<HTMLElement>(selector)
        if (!hit) throw new Error(`Scene "${id}": nothing matches ${selector}`)
        return hit
      }
      const all = (selector: string) => [...el.querySelectorAll<HTMLElement>(selector)]

      const mm = gsap.matchMedia()
      mm.add(
        { wide: `not all and ${TALL}`, narrow: TALL },
        (context) => {
          if (viewport.still) return
          const { narrow } = context.conditions as { narrow: boolean }
          const tl = gsap.timeline({
            defaults: { ease: 'none' },
            scrollTrigger: { trigger: el, start: 'top top', end: 'bottom bottom', scrub: true, invalidateOnRefresh: true },
          })
          const undo = build?.({ el, tl, q, all, mobile: narrow })
          // Pad to the authored length, so positions stay in screens.
          tl.set({}, {}, len)
          const drop = moves ? dot.contribute(id, moves({ el, q, all, mobile: narrow })) : undefined
          const leave = head ? headTrack.contribute(id, head(narrow)) : undefined
          remeasure()
          return () => {
            undo?.()
            drop?.()
            leave?.()
          }
        },
      )
      return release
    },
    { scope: ref },
  )

  return ref
}
