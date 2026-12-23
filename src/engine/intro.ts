import { gsap } from 'gsap'
import { director } from './director'
import { blend, dot, type Pose } from './dot'
import { damp, ease, lerp, unlerp } from './math'
import { loading } from './loading'
import { viewport } from './viewport'

/** Opening state shared with the canvas: how much of David the light has found. */
export const intro = { light: 0, played: false, ring: 0 }

/** Share of the flight that goes up before it comes down. */
const TOSS = 0.36

const RING = () => (viewport.mobile ? 34 : 46)

/** Waits where his face is going to be. */
const waiting = (r: number): Pose => ({
  x: viewport.w * (viewport.mobile ? 0.6 : 0.77),
  y: viewport.h * (viewport.mobile ? 0.63 : 0.47),
  r,
  front: true,
  sx: 1,
  sy: 1,
  rot: 0,
})

/** No curtain: the visitor starts in the middle of the story. David lights up when he is ready. */
export function skipIntro() {
  intro.played = true
  if (intro.light) return
  const light = () => {
    if (!loading.done) return
    stop()
    gsap.to(intro, { light: 1, duration: 1.2, ease: 'power2.inOut' })
  }
  const stop = loading.subscribe(light)
  light()
}

/**
 * Runs once, in time and not on scroll: the dot fills its ring while assets load,
 * lets go, and lands as the period. The sentence is only finished when the site is.
 */
export function playIntro(headline: HTMLElement, ringElement: HTMLElement) {
  const letters = headline.querySelectorAll('[data-word="intent"] [data-char]')
  const state = { filled: 0.04, fall: 0, squash: 0 }
  const place = () => {
    const p = waiting(RING())
    ringElement.style.width = ringElement.style.height = `${RING() * 2}px`
    ringElement.style.transform = `translate(${p.x - RING()}px, ${p.y - RING()}px)`
  }
  place()
  gsap.set(ringElement, { autoAlpha: 1 })

  let last = performance.now()
  // Coming from another page it was already somewhere.
  const before = dot.placed ? { pose: { ...dot.pose }, at: last } : null
  const arriving = (p: Pose, now: number) => (before ? blend(before.pose, p, unlerp(0, 700, now - before.at), { ease: ease.inOutCubic }) : p)
  dot.override = (track) => {
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    if (state.fall === 0) {
      if (director.y > viewport.h * 0.2) {
        // Scrolled away before everything was loaded: the show goes on without the curtain.
        gsap.to(ringElement, { autoAlpha: 0, duration: 0.2 })
        dot.glide()
        skipIntro()
        return dot.pose
      }
      place()
      state.filled = damp(state.filled, loading.done ? 1.02 : Math.max(0.04, loading.progress), loading.done ? 9 : 5, dt)
      if (loading.done && state.filled > 0.995) release()
      return arriving(waiting(RING() * Math.sqrt(Math.min(1, state.filled))), now)
    }
    // Thrown, not slid: sideways at a steady pace, down with gravity and two small bounces.
    const t = state.fall
    const from = waiting(RING())
    const p = blend(from, track, t, { ease: ease.outQuad, easeY: ease.outBounce })
    if (track.y < from.y) {
      // The sentence is above it (phones), so it is tossed up first and still drops into place.
      const apex = track.y - viewport.h * 0.14
      p.y = t < TOSS ? lerp(from.y, apex, ease.outQuad(t / TOSS)) : lerp(apex, track.y, ease.outBounce((t - TOSS) / (1 - TOSS)))
    }
    const start = Math.min(1, t * 2.6)
    p.r = RING() + (track.r - RING()) * ease.inOutQuad(start)
    p.sx = track.sx * (1 + state.squash * 0.32)
    p.sy = track.sy * (1 - state.squash * 0.32)
    return p
  }

  const up = viewport.mobile
  const flight = up ? 1.35 : 1.15
  const landing = 0.05 + flight * (up ? TOSS + (1 - TOSS) * 0.3636 : 0.3636)
  const tl = gsap.timeline({ paused: true })
  tl.to(ringElement, { autoAlpha: 0, duration: 0.25 }, 0)
    .to(state, { fall: 1, duration: flight, ease: 'none' }, 0.05)
    .to(state, { squash: 1, duration: 0.05, ease: 'power2.out' }, landing - 0.02)
    .to(state, { squash: 0, duration: 0.32, ease: 'elastic.out(1.1, 0.4)' }, '>')
    // The word feels it land.
    .to(letters, { yPercent: 2.6, duration: 0.07, ease: 'power2.out', stagger: { each: 0.018, from: 'end' } }, landing)
    .to(letters, { yPercent: 0, duration: 0.7, ease: 'elastic.out(1, 0.45)', stagger: { each: 0.018, from: 'end' } }, landing + 0.07)
    .to(intro, { light: 1, duration: 2.1, ease: 'power2.inOut' }, 0.15)
    .add(() => {
      dot.override = null
      intro.played = true
    }, 0.05 + flight)

  intro.light = 0
  let released = false
  function release() {
    if (released) return
    released = true
    state.fall = 0.0001
    tl.play(0)
  }

  return () => {
    tl.kill()
    if (!intro.played) dot.override = null
    gsap.set(ringElement, { autoAlpha: 0 })
    gsap.set(letters, { clearProps: 'transform' })
    // Left the page half way through: David is simply there next time.
    if (released) {
      intro.light = 1
      intro.played = true
    }
  }
}
