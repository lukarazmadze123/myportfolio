import type { PoseInput } from './dot'
import { head, headUnit, project } from './head'
import { clamp, lerp } from './math'
import { pointer } from './pointer'
import { viewport } from './viewport'

/** Landmarks read off the scan, in head units: height and depth along the middle of the face. */
export const FACE = {
  crown: 0.72,
  hairline: 0.25,
  brow: 0.1,
  noseTip: -0.215,
  noseBase: -0.27,
  chin: -0.54,
  /** He fits a circle: 1.26 from crown to chin, 1.21 from fringe to nape. */
  circle: { y: 0.09, z: 0.055, r: 0.63 },
} as const

/** Where the pen first touches the drawing: the tip of his nose. */
export const PEN: [number, number, number] = [0.021, FACE.noseTip, 0.455]

/** The one full stop of the typeset page that the dot replaces. Filled in when the page is set. */
export const pagePeriod = { x: 720, y: 400, row: 0, size: 14, width: 1440 }

/** How far the lines of the page have slid, in pixels. */
export const pageDrift = () => (head.leave + head.settle) * viewport.w * 0.16

/** The disc behind his head. */
export function disc(): PoseInput {
  const u = headUnit()
  const wide = !viewport.mobile
  return {
    x: head.x * viewport.w + u * (wide ? 0.17 : 0.1),
    y: head.y * viewport.h - u * (wide ? -0.02 : 0.1),
    r: u * (wide ? 0.7 : 0.58),
    front: false,
  }
}

/** A circle around his head, seen in the same perspective as he is. Angle 0 is in front of his face. */
export function orbit(angle: number, radius: number, y: number, size: number): PoseInput {
  const p = project(Math.sin(angle) * radius, y, Math.cos(angle) * radius, false)
  return { x: p.x, y: p.y, r: (size * p.k) / headUnit(), front: Math.cos(angle) > -0.02 }
}

/** The dot as the full stop of a sentence on the page, sliding along with its line. */
export function printed(): PoseInput {
  const p = pagePeriod
  const way = p.row % 2 === 0 ? 1 : -1
  const raw = p.x + way * pageDrift() * (0.6 + 0.4 * ((p.row * 0.37) % 1))
  const x = ((raw % p.width) + p.width) % p.width
  // Set in a heavier weight than the rest of the page: it is the one mark that matters.
  const r = p.size * 0.36
  return { x: x - (p.width - viewport.w) / 2 + r * 0.9, y: p.y - r * 0.8, r }
}

export function pen(): PoseInput {
  const p = project(...PEN)
  return { x: p.x, y: p.y, r: viewport.mobile ? 5 : 7 }
}

/** Point on the compass circle. 0 is the top, running clockwise. */
export function compass(t: number): PoseInput {
  const c = compassCircle()
  const a = t * Math.PI * 2 - Math.PI / 2
  return { x: c.x + Math.cos(a) * c.r, y: c.y + Math.sin(a) * c.r, r: viewport.mobile ? 5 : 7 }
}

export function compassCircle() {
  const { y, z, r } = FACE.circle
  const p = project(0, y, z)
  return { x: p.x, y: p.y, r: r * headUnit() }
}

/** The dot as the lamp. Follows the cursor; without one it sweeps past him as the page scrolls. */
export function lamp(sweep: number): PoseInput {
  const u = headUnit()
  const k = pointer.seen
  const s = clamp(sweep)
  const x = head.x * viewport.w + u * lerp(-0.86, 0.72, s)
  const y = head.y * viewport.h - u * (0.34 + 0.34 * Math.sin(Math.PI * s))
  return { x: lerp(x, pointer.x * viewport.w, k), y: lerp(y, pointer.y * viewport.h, k), r: viewport.mobile ? 9 : 13 }
}
