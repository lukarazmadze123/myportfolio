import { director } from './director'
import { dot } from './dot'
import { ease, lerp, unlerp } from './math'
import { viewport } from './viewport'

export interface WipeTiming {
  /** When the dot swells over the screen, in scene time. */
  flood: [number, number]
  /** When the next world opens inside it. */
  open: [number, number]
}

/** Screens the next world shares with the one before it. The flood has to be complete by then. */
export const LAP = 0.6
/**
 * The same moment on a phone, where a scene takes about three quarters of the way. With more than this
 * the next world would begin while the last one is still moving the dot, and there would be two of them.
 */
export const LAP_PHONE = 0.45
export const WIPE: WipeTiming = { flood: [0, 0.56], open: [0.2, 0.74] }

/**
 * The dot swells from wherever the last scene left it, floods the screen,
 * and the next world opens inside with the dot still at its centre.
 */
export function wipe(id: string, { flood, open }: WipeTiming) {
  const t = director.time(id)
  const before = director.y < director.at(id, 0)
  const from = dot.sample(director.at(id, 0)) ?? dot.pose
  const reach = Math.hypot(Math.max(from.x, viewport.w - from.x), Math.max(from.y, viewport.h - from.y)) + 4
  const out = before ? 0 : lerp(from.r, reach, ease.inOutCubic(unlerp(flood[0], flood[1], t)))
  const inner = reach * ease.inOutCubic(unlerp(open[0], open[1], t))
  return { x: from.x, y: from.y, out, inner, full: inner >= reach }
}
