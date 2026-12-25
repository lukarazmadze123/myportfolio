import type { PoseInput } from './dot'
import { head, headUnit, project } from './head'
import { clamp, lerp } from './math'
import { pointer } from './pointer'
import { viewport } from './viewport'

/** Landmarks read off the bust, in head units: height and depth along the middle of the face. */
export const FACE = {
  crown: 0.68,
  hairline: 0.37,
  brow: 0.09,
  noseTip: -0.215,
  noseBase: -0.27,
  chin: -0.59,
  /** He fits a circle: 1.27 from crown to chin, 1.23 from fringe to nape. */
  circle: { y: 0.045, z: -0.25, r: 0.635 },
} as const

/** Where the pen first touches the drawing: the tip of his nose. */
export const PEN: [number, number, number] = [-0.018, FACE.noseTip, 0.509]

/** The seat among the things that stays free for the dot when the collection is laid out. Filled in by the canvas. */
export const pageSeat = { x: 900, y: 420, r: 30 }

/** Where the words of that scene stand, in pixels. The collection keeps clear of it. Filled in by the scene. */
export const words = { left: 40, right: 660, top: 330, bottom: 570 }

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

/** How steeply the orbit leans: high over the crown at the back, low in front of the chin. */
const LEAN = { wide: 0.6, narrow: 0.73 }

/**
 * A ring around his head, seen in the same perspective as he is. Angle 0 is in front of his face.
 * It passes over the crown, not behind it, and stays inside the screen, so the dot is never lost. It is always
 * in front: what grows on his head reaches further than the ring.
 */
export function orbit(angle: number, radius: number, y: number, size: number): PoseInput {
  const p = project(Math.sin(angle) * radius, y - LEAN[viewport.mobile ? 'narrow' : 'wide'] * Math.cos(angle), Math.cos(angle) * radius, false)
  const r = (size * p.k) / headUnit()
  const middle = head.x * viewport.w
  const room = (p.x > middle ? viewport.w - middle : middle) - size - 10
  const squeeze = Math.min(1, room / (radius * headUnit()))
  return { x: clamp(middle + (p.x - middle) * squeeze, r + 8, viewport.w - r - 8), y: p.y, r, front: true }
}

/** The dot as one more thing in the collection. */
export const seated = (): PoseInput => ({ ...pageSeat })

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
  const r = viewport.mobile ? 9 : 13
  return { x: clamp(lerp(x, pointer.x * viewport.w, k), r + 8, viewport.w - r - 8), y: lerp(y, pointer.y * viewport.h, k), r }
}
