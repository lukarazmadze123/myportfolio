import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { director, type Place } from './director'
import { dot } from './dot'
import { headTrack } from './head'
import { ink } from './ink'
import { intro } from './intro'
import { pointer, startPointer } from './pointer'
import { measureViewport, viewport } from './viewport'

type Tick = (time: number, dt: number) => void

/** Fixed order inside a frame: scroll, tracks, dot, scenes, the header above them, then the canvas. */
const PHASES = ['dot', 'dom', 'header', 'gl'] as const
type Phase = (typeof PHASES)[number]
const ticks: Record<Phase, Set<Tick>> = { dot: new Set(), dom: new Set(), header: new Set(), gl: new Set() }

export function onTick(phase: Phase, fn: Tick) {
  ticks[phase].add(fn)
  stir()
  return () => {
    ticks[phase].delete(fn)
    stir()
  }
}

/** All that the scenes and the header follow. While it stays the same, there is nothing to set again. */
function moment() {
  const { x, y, r, front, over, sx, sy, rot } = dot.pose
  const place = [x, y, r, sx * 100, sy * 100, rot * 100].map((v) => v.toFixed(2))
  return [director.y, viewport.w, viewport.h, ...place, front, over, intro.light].join()
}
let shown = ''
let looked = 0
let stirred = true

/** Something else has changed: a scene was measured again, a picture has arrived. */
export function stir() {
  stirred = true
}

let lenis: Lenis | null = null
export const getLenis = () => lenis

let last = 0
export function frame(time: number) {
  const dt = Math.min(0.1, Math.max(0.001, time - last))
  last = time
  lenis?.raf(time * 1000)
  director.y = lenis?.isScrolling === 'smooth' ? lenis.animatedScroll : window.scrollY
  pointer.update(dt)
  headTrack.update(director.y)
  dot.update(director.y, dt)
  // A page that somebody reads costs nothing. Twice a second it is looked after all the same,
  // in case something has changed without saying so.
  const now = moment()
  const rest = !stirred && now === shown && time - looked < 0.5
  if (!rest) {
    stirred = false
    shown = now
    looked = time
    ink.begin()
  }
  for (const phase of PHASES) {
    if (rest && (phase === 'dom' || phase === 'header')) continue
    for (const fn of ticks[phase]) fn(time, dt)
  }
}

export function remeasure() {
  measureViewport()
  director.measure()
  headTrack.compile()
  dot.compile()
  stir()
}

let kept: (Place & { y: number }) | undefined

/**
 * ScrollTrigger waits until the window has stopped changing. What is drawn by hand follows at once.
 * Every scene is as tall as the window, so the same pixel is now another moment of the story:
 * the page moves along, and a phone that is turned stays where its reader was.
 */
function follow() {
  const { w, h } = viewport
  measureViewport()
  // On phones the bars of the browser come and go with the scroll. That changes neither.
  if (viewport.w === w && viewport.h === h) return
  // Whoever drags a corner of the window does not scroll. The moment is noted once, or rounding would wear it down.
  if (!kept || !director.has(kept.id) || Math.abs(director.y - kept.y) > 1) {
    const place = viewport.still ? undefined : director.place()
    kept = place && { ...place, y: 0 }
  }
  remeasure()
  if (!kept) return
  jump(director.at(kept.id, kept.time))
  kept.y = director.y
}

export function startLoop() {
  gsap.registerPlugin(ScrollTrigger)
  measureViewport()
  ScrollTrigger.config({ ignoreMobileResize: true })
  gsap.ticker.lagSmoothing(0)

  if (!viewport.still) {
    lenis = new Lenis({ lerp: 0.115, wheelMultiplier: 1, autoRaf: false, anchors: false })
    lenis.on('scroll', ScrollTrigger.update)
  }
  const stopPointer = startPointer()
  window.addEventListener('resize', follow)
  ScrollTrigger.addEventListener('refresh', remeasure)
  gsap.ticker.add(frame)

  return () => {
    gsap.ticker.remove(frame)
    window.removeEventListener('resize', follow)
    ScrollTrigger.removeEventListener('refresh', remeasure)
    stopPointer()
    lenis?.destroy()
    lenis = null
  }
}

/** Moves the page at once and brings every layer to the new position within the same frame. */
export function jump(y: number) {
  // On a page that has just changed Lenis still knows the height of the last one.
  lenis?.resize()
  if (lenis) lenis.scrollTo(y, { immediate: true, force: true })
  else window.scrollTo(0, y)
  ScrollTrigger.update()
  frame(gsap.ticker.time)
}
