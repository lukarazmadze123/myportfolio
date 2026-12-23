import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { director } from './director'
import { dot } from './dot'
import { headTrack } from './head'
import { ink } from './ink'
import { pointer, startPointer } from './pointer'
import { measureViewport, viewport } from './viewport'

type Tick = (time: number, dt: number) => void

/** Fixed order inside a frame: scroll, tracks, dot, scenes, the header above them, then the canvas. */
const PHASES = ['dot', 'dom', 'header', 'gl'] as const
type Phase = (typeof PHASES)[number]
const ticks: Record<Phase, Set<Tick>> = { dot: new Set(), dom: new Set(), header: new Set(), gl: new Set() }

export function onTick(phase: Phase, fn: Tick) {
  ticks[phase].add(fn)
  return () => void ticks[phase].delete(fn)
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
  ink.begin()
  for (const phase of PHASES) for (const fn of ticks[phase]) fn(time, dt)
}

export function remeasure() {
  measureViewport()
  director.measure()
  headTrack.compile()
  dot.compile()
}

export function startLoop() {
  gsap.registerPlugin(ScrollTrigger)
  measureViewport()
  ScrollTrigger.config({ ignoreMobileResize: true })
  gsap.ticker.lagSmoothing(0)

  if (!viewport.reduced) {
    lenis = new Lenis({ lerp: 0.115, wheelMultiplier: 1, autoRaf: false, anchors: false })
    lenis.on('scroll', ScrollTrigger.update)
  }
  const stopPointer = startPointer()
  ScrollTrigger.addEventListener('refresh', remeasure)
  gsap.ticker.add(frame)

  return () => {
    gsap.ticker.remove(frame)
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
