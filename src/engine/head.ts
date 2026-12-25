import { clamp } from './math'
import { Track, type Cue } from './track'
import { viewport } from './viewport'

/** Everything the renderer needs to know about the bust at one moment. */
const wide = {
  /** Where the middle of the face sits on screen, 0..1 from the top left. */
  x: 0.785,
  y: 0.54,
  /** Height of the whole bust in screens. Growing it moves the camera in, it does not scale the model. */
  h: 1.26,
  yaw: -1.04,
  pitch: 0.02,
  roll: 0,
  /** The sun: its strength, and how far to the right and up it stands for every step towards the visitor. */
  sun: 1,
  sx: -0.76,
  sy: 0.37,
  /** 1 is the red light of a low sun, 0 is the middle of the day. */
  dusk: 0,
  /** What is left in the shade: the sky over the street and what the pavement throws back. */
  sky: 1,
  /** How far the wall has gone up behind him, in screens. */
  pan: 0,
  /** Red bounce from the disc behind him. */
  rim: 0,
  /** Marble leaving the head, and marble returning from the base up. */
  breakup: 0,
  fill: 0,
  /** The things he is made of: standing in for the stone, on their way to the wall, coming home, shrinking into drawing nodes. */
  things: 0,
  leave: 0,
  settle: 0,
  shrink: 0,
  /** Blueprint: lines growing, lines giving way to stone. */
  cage: 0,
  cageOut: 0,
  /** The dot as a lamp. The sun has to be down by then: there is one light at a time. */
  lamp: 0,
}

export type HeadState = typeof wide
export type HeadCue = Cue<HeadState>

const narrow: HeadState = { ...wide, x: 0.6, y: 0.6, h: 0.72 }

export const headTrack = new Track<HeadState>({ ...wide })
export const head = headTrack.state
/** Where he stands on the first screen. */
export const headRest = (mobile: boolean) => (mobile ? narrow : wide)

/** How far below the middle of his face the lower edge of the screen cuts him, in shares of his height (two units). */
export const FOOT = 0.55
/** Low enough for the lower edge of the screen to cut him through the shoulders, `h` screens tall. */
const CUT = (h: number) => 1.004 - h * FOOT

/** How far he reaches above the middle of his face, in shares of his height: his hair, and the town of things on it. */
export const CROWN = { hair: 0.356, town: 0.455 }
/** The links of the header end here, in pixels. */
export const LINKS = 46
const tallest = (crown: number) => (1.004 - LINKS / viewport.h) / (FOOT + crown)

/** On a wide screen he stands on its lower edge, `h` screens tall or as tall as there is room for under the header. */
export function standing(x: number, h: number, crown = CROWN.hair) {
  const tall = () => Math.min(h, tallest(crown))
  return { x, h: tall, y: () => CUT(tall()) }
}

/**
 * On a phone he stands behind the parapet, `h` screens tall or as tall as there is room for between it and
 * what is above him. Both in pixels: the height of the parapet, and where the room begins.
 */
export function behindSill(x: number, h: number, sill = () => viewport.sill, top = () => 66, crown = CROWN.hair) {
  const tall = () => Math.min(h, (viewport.h - sill() - top()) / viewport.h / (FOOT + crown - 0.016))
  return { x, h: tall, y: () => 1.012 - sill() / viewport.h - tall() * FOOT }
}

/** The box of the headline, and where the ground under him begins. In pixels. */
export interface Anchor {
  right: number
  bottom: number
  floor: number
}

/**
 * The bust belongs to the headline, not to the window: whatever the shape of the screen,
 * he stands clear of the words and looks at them. On a phone he stands under them, behind the parapet.
 */
export function anchorHead({ right, bottom, floor }: Anchor) {
  const { w, h, mobile } = viewport
  const rest = headRest(mobile)
  if (mobile) {
    const unit = Math.min((floor - bottom) / 1.65, w * 0.7)
    rest.h = (unit * 2) / h
    rest.x = 0.54
    rest.y = (floor - unit * 0.95) / h
    return
  }
  const unit = Math.min(h * 0.63, w * 0.42, (tallest(CROWN.hair) * h) / 2)
  rest.h = (unit * 2) / h
  rest.x = clamp((right + unit * 0.64) / w, 0.62, 0.76)
  rest.y = CUT(rest.h)
}

export const FOV = 24
const TAN = Math.tan((FOV * Math.PI) / 360)

/** Camera distance that makes the two-unit bust `h` screens tall. */
export const cameraDistance = (h: number) => 1 / (h * TAN)

/**
 * Projects a point given in head units to screen pixels. Same maths as the WebGL camera,
 * so HTML and SVG can be pinned to the face without asking three.js.
 */
export function project(px: number, py: number, pz: number, turn = true) {
  let x = px
  let y = py
  let z = pz
  if (turn) {
    const cy = Math.cos(head.yaw)
    const sy = Math.sin(head.yaw)
    const cp = Math.cos(head.pitch)
    const sp = Math.sin(head.pitch)
    // Same order as three's Euler 'YXZ' without roll: pitch first, then yaw.
    const y1 = y * cp - z * sp
    const z1 = y * sp + z * cp
    x = px * cy + z1 * sy
    z = -px * sy + z1 * cy
    y = y1
  }
  const d = cameraDistance(head.h)
  const k = (d / (d - z)) * head.h * viewport.h * 0.5
  return { x: head.x * viewport.w + x * k, y: head.y * viewport.h - y * k, k }
}

/** Pixels per head unit at the face plane. */
export const headUnit = () => head.h * viewport.h * 0.5
