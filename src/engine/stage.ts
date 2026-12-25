import { director } from './director'
import { resolveScene } from './scenes'

/**
 * The bust is on for the first two scenes. Then the worlds cover him and WebGL rests,
 * until the brick gathers itself at the end and gives the wall free again.
 */
export const stage = {
  /** Pages without him: the case studies. */
  away: false,
}

/** By this time in the first world its ground fills the screen. */
const COVERED = 1.1

export function headIsOn() {
  if (stage.away) return false
  if (director.has('end') && director.y > director.at('end', 0)) return true
  const world = resolveScene('work')
  return !world || director.y < director.at(world, COVERED)
}
