import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { director } from './director'
import { dot } from './dot'
import { headTrack } from './head'
import { ink } from './ink'
import { intro } from './intro'
import { pointer, startPointer } from './pointer'
import { stage } from './stage'
import { measureViewport, viewport } from './viewport'
import { weave } from './weave'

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
  return [director.y, viewport.w, viewport.h, ...place, front, over, intro.light, weave.drawn, stage.finale].join()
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
