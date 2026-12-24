'use client'

import { useLayoutEffect, useRef } from 'react'
import { director, type Place } from '@/engine/director'
import { dot, type Pose } from '@/engine/dot'
import { intro, playIntro, skipIntro } from '@/engine/intro'
import { jump, onTick, remeasure } from '@/engine/loop'
import { aim, cast, goTo } from '@/engine/navigate'
import { resolveScene } from '@/engine/scenes'
import { entryKey, places, trail } from '@/engine/trail'
import { viewport } from '@/engine/viewport'

/** The browser brings the page back to where it was, instead of opening it. */
function restored() {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  return entry?.type === 'reload' || entry?.type === 'back_forward'
}

const hash = () => decodeURIComponent(location.hash.slice(1))

/**
 * Stands after the last scene, so every scene knows its place when this runs.
 * Decides how the visitor enters the story: with the curtain, through a link into the middle,
 * or at the place they left. All of it happens before the page is painted.
 */
export function Arrival() {
  const entry = useRef<{ within: boolean; again: boolean; key: string; from: Pose } | null>(null)

  useLayoutEffect(() => {
    entry.current ??= { within: dot.placed, again: dot.placed ? trail.steppedTo === location.href : restored(), key: entryKey(), from: { ...dot.pose } }
    const { within, again, key, from } = entry.current
    // On the way back the address may still name a scene the visitor has long left.
    const id = again || !hash() ? null : resolveScene(hash())
    const scene = id ? director.scenes.get(id)! : null

    /** Somebody changes the address by hand. */
    const typed = (e: PopStateEvent) => {
      if (!e.state) goTo(hash())
    }
    window.addEventListener('popstate', typed)
    const leave = () => {
      window.removeEventListener('popstate', typed)
      trail.steppedTo = ''
    }
    if (viewport.still) {
      if (within) scene?.el.scrollIntoView()
      return leave
    }

    if (within) aim(from)
    remeasure()
    const top = within && !again && !scene
    if (top) window.scrollTo(0, 0)
    const left = again ? places.get(key) : undefined
    const y = scene ? director.at(scene.id, scene.rest) : top ? 0 : left && director.at(left.id, left.time)
    let stop: (() => void) | undefined
    let released = 0
    if (intro.played || (y ?? window.scrollY) > viewport.h * 0.2) {
      if (!intro.played) skipIntro()
      if (y !== undefined) jump(y)
      if (within && 'startViewTransition' in document) {
        cast(true)
        released = window.setTimeout(cast, 1200, false)
      }
      if (within && !document.documentElement.classList.contains('flooded')) dot.glide(0.85, from)
    } else {
      if (y !== undefined) jump(y)
      stop = playIntro(document.querySelector<HTMLElement>('#opening h1')!, document.querySelector<HTMLElement>('[data-ring]')!)
    }
    // Browsers have their own idea of the way back and carry it out after this: with a #hash they go to its section.
    const settle = left ? requestAnimationFrame(() => jump(director.at(left.id, left.time))) : 0
    // When this page goes, its scenes go first. So the moment is noted on the way.
    let place: Place | undefined
    const untick = onTick('dom', () => (place = director.place()))
    return () => {
      leave()
      untick()
      cancelAnimationFrame(settle)
      clearTimeout(released)
      cast(false)
      if (place) places.set(key, place)
      stop?.()
    }
  }, [])

  return null
}
