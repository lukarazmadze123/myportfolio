import { director } from './director'
import { resolveScene } from './scenes'

/**
 * David is on for the first two scenes. Then the worlds cover him and WebGL rests,
 * until a sent message brings him back for the last picture.
 */
export const stage = {
  finale: false,
  /** Pages without him: the case studies. */
  away: false,
}

/** By this time in the first world its ground fills the screen. */
const COVERED = 1.1

export function headIsOn() {
  if (stage.finale) return true
  if (stage.away) return false
  const world = resolveScene('work')
  return !world || director.y < director.at(world, COVERED)
}
