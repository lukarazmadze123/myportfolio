import { useLayoutEffect, type RefObject } from 'react'
import { director } from './director'
import { blend, dot, type Pose } from './dot'
import { ink, NIGHT, type Ground } from './ink'
import { getLenis, onTick, remeasure } from './loop'
import { ease, unlerp } from './math'
import { aim } from './navigate'
import { stage } from './stage'
import { measureViewport, viewport } from './viewport'

/**
 * On quiet pages the dot is a full stop that reads along: it finishes one heading,
 * and when that has been read it moves on to finish the next.
 * Marks its places with `[data-stop]`; parts with their own colours carry `data-ink` and `data-paper`.
 */
export function useStops(ref: RefObject<HTMLElement | null>, ground: Ground) {
  // Before the paint and in the same step in which the old page goes, or the dot would hang in the air in between.
  useLayoutEffect(() => {
    measureViewport()
    ink.base = ground
    const restore = () => void (ink.base = NIGHT)
    if (viewport.still) return restore
    const root = ref.current!
    let stops: { x: number; y: number; r: number }[] = []
    let limit = 0
    const measure = () => {
      const y = window.scrollY
      limit = document.documentElement.scrollHeight - window.innerHeight
      stops = [...root.querySelectorAll('[data-stop]')].map((el) => {
        const b = el.getBoundingClientRect()
        return { x: b.left + b.width / 2, y: b.top + y + b.height / 2, r: b.width / 2 }
      })
    }
    const at = (i: number, y: number): Pose => ({ x: stops[i].x, y: stops[i].y - y, r: stops[i].r, front: true, sx: 1, sy: 1, rot: 0 })
    const pose = () => {
      const y = director.y
      for (let i = 0; i < stops.length - 1; i++) {
        let leave = Math.max(0, stops[i].y - viewport.h * 0.3)
        let arrive = Math.min(stops[i + 1].y - viewport.h * 0.62, limit - 1)
        if (arrive - leave < viewport.h * 0.18) {
          const middle = (arrive + leave) / 2
          leave = Math.max(0, middle - viewport.h * 0.09)
          arrive = leave + viewport.h * 0.18
        }
        if (y < leave) return at(i, y)
        if (y < arrive) return blend(at(i, y), at(i + 1, y), unlerp(leave, arrive, y), { ease: ease.inOutSine, arc: i % 2 ? 0.1 : -0.1 })
      }
      return at(stops.length - 1, y)
    }

    stage.away = true
    getLenis()?.scrollTo(window.scrollY, { immediate: true, force: true })
    if (dot.placed) aim()
    dot.glide(dot.placed ? 0.85 : 1.1)
    const unwatch = director.onMeasure(measure)
    remeasure()
    const release = dot.setOrigin(pose)
    const observer = new ResizeObserver(() => remeasure())
    observer.observe(root)
    const parts = [...root.querySelectorAll<HTMLElement>('[data-ink]')]
    const grounds = parts.map(({ dataset }) => ({ ink: dataset.ink!, paper: dataset.paper! }))
    const untick = onTick('dom', () => {
      const now = grounds[parts.findLastIndex((part) => part.getBoundingClientRect().top < 32)] ?? ground
      if (now === ink.base) return
      ink.base = now
      ink.begin()
    })
    return () => {
      untick()
      observer.disconnect()
      release()
      unwatch()
      stage.away = false
      restore()
    }
  }, [ground, ref])
}
