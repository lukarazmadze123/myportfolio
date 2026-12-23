import { Track, type Cue } from './track'
import { viewport } from './viewport'

/** Everything the renderer needs to know about David at one moment. */
const wide = {
  /** Where the middle of the face sits on screen, 0..1 from the top left. */
  x: 0.815,
  y: 0.49,
  /** Height of the whole bust in screens. Growing it moves the camera in, it does not scale the model. */
  h: 1.22,
  yaw: -1.04,
  pitch: 0.02,
  roll: 0,
  /** Key light: strength, position in head units (y up, z towards the visitor) and what it points at. */
  key: 1,
  lx: -1.05,
  ly: 1.32,
  lz: 1.8,
  ax: -0.24,
  ay: -0.16,
  az: 0.3,
  /** Half angle of the lamp in degrees. */
  cone: 13.5,
  fillLight: 0.045,
  /** Orange bounce from the disc behind him. */
  rim: 0,
  /** Marble leaving the face as letters, and marble returning from the base up. */
  breakup: 0,
  fill: 0,
  /** Letters: visible, leaving the face, coming home, shrinking into drawing nodes. */
  glyphs: 0,
  leave: 0,
  settle: 0,
  shrink: 0,
  /** Blueprint: lines growing, lines giving way to stone. */
  cage: 0,
  cageOut: 0,
  /** How far the cursor owns the lamp. */
  lamp: 0,
}

export type HeadState = typeof wide
export type HeadCue = Cue<HeadState>

const narrow: HeadState = { ...wide, x: 0.6, y: 0.6, h: 0.72, ay: -0.02, cone: 11 }

export const headTrack = new Track<HeadState>({ ...wide })
export const head = headTrack.state
export const headRest = (mobile: boolean) => (mobile ? narrow : wide)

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
