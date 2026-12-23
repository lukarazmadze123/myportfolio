import { lerp } from '@/engine/math'

export type Point = [number, number]
/** Four points of a cubic curve. */
export type Piece = [Point, Point, Point, Point]

export const straight = (a: Point, b: Point): Piece => [
  a,
  [lerp(a[0], b[0], 1 / 3), lerp(a[1], b[1], 1 / 3)],
  [lerp(a[0], b[0], 2 / 3), lerp(a[1], b[1], 2 / 3)],
  b,
]

function on([a, b, c, d]: Piece, t: number): Point {
  const u = 1 - t
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
  return [a[0] * k[0] + b[0] * k[1] + c[0] * k[2] + d[0] * k[3], a[1] * k[0] + b[1] * k[1] + c[1] * k[2] + d[1] * k[3]]
}

const print = (p: Point) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`

/** A route made of curves, measured once so that something can travel along it at an even pace. */
export function wire(...pieces: Piece[]) {
  const points: Point[] = [pieces[0][0]]
  for (const piece of pieces) for (let i = 1; i <= 14; i++) points.push(on(piece, i / 14))
  const run = [0]
  for (let i = 1; i < points.length; i++) run.push(run[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  const total = run[run.length - 1]
  return {
    d: `M${print(points[0])}${pieces.map((p) => `C${print(p[1])} ${print(p[2])} ${print(p[3])}`).join('')}`,
    at(share: number): Point {
      const s = share * total
      let i = 1
      while (i < run.length - 1 && run[i] < s) i++
      const u = (s - run[i - 1]) / (run[i] - run[i - 1] || 1)
      return [lerp(points[i - 1][0], points[i][0], u), lerp(points[i - 1][1], points[i][1], u)]
    },
  }
}
export type Wire = ReturnType<typeof wire>
