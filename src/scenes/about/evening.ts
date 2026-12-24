import evening from '@/content/evening.json'
import type { PoseInput } from '@/engine/dot'
import { clamp, ease, lerp, smooth, unlerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'
import type { Evening } from '@/gl/dusk'

/** Moments of the evening, in scene time. */
export const EVENING = {
  /** The town comes up while the scene before leaves at the top. */
  rise: [0, 0.6],
  /** The dot has become the sun, and only its upper edge still looks over the hills. */
  sun: [0.6, 2.3],
  lamps: [0.25, 1.36],
  flood: [2.72, 3.34],
} as const

/** The way of the sun: scene time, its place across the picture, and how far above the hills it is there. */
type Way = [number, number, number][]

/** Puts what the Blender render says about its picture together with how the scene wants to use it. */
function picture(known: (typeof evening)['wide'], stand: number, cut: number, end: number, way: Way) {
  const { w, h, hills, outline } = known
  return { w, h, hills, outline, tower: known.tower as Evening['tower'], stand, cut, end, way: way.map(([t, x, above]) => [t, x, hills - above]) }
}

/**
 * The picture of the town: its size, where the tower stands in it and where it wants to stand on the screen.
 * `way` is the way of the sun through it: scene time, and the place in shares of the picture. `hills` is how
 * high the hills are where it goes down. `outline` is how far down the sky reaches, in columns from left to right.
 */
const PICTURE = {
  wide: picture(evening.wide, 0.4, 0.35, 0.77, [
    [0.6, 0.86, 0.35],
    [1.0, 0.838, 0.25],
    [1.4, 0.815, 0.15],
    [1.9, 0.789, 0.045],
  ]),
  tall: picture(evening.tall, 0.63, 0.5, 0.75, [
    [0.6, 0.62, 0.19],
    [1.0, 0.68, 0.14],
    [1.4, 0.72, 0.09],
    [1.9, 0.745, 0.032],
  ]),
}

/** One line of the words in the sky, in pixels on the stage. */
export interface Line {
  left: number
  right: number
  bottom: number
}
let words: Line[] = []
export const setWords = (lines: Line[]) => void (words = lines)
/** Between the last line and the hills. */
const AIR = 12

/**
 * Lays the picture over the stage so that the tower stands where the sentence leaves room for it. On a low
 * screen it hangs further down, so that the hills begin below the words.
 */
export function town() {
  const { w, h, mobile } = viewport
  const picture = PICTURE[mobile ? 'tall' : 'wide']
  const scale = Math.max(w / picture.w, h / picture.h)
  const [width, height] = [picture.w * scale, picture.h * scale]
  const spire = (picture.tower[0] + picture.tower[1]) / 2
  const x = clamp(w * picture.stand - spire * width, w - width, 0)
  let y = (h - height) * picture.cut
  const { outline } = picture
  outline.forEach((top, i) => {
    const [left, right] = [i, i + 1].map((k) => x + (k / outline.length) * width)
    for (const line of words) if (line.right > left && line.left < right) y = Math.max(y, line.bottom + AIR - top * height)
  })
  return { x, y, w: width, h: height, spire: x + spire * width, picture }
}

export const sunRadius = () => (viewport.mobile ? viewport.w * 0.088 : Math.min(viewport.w * 0.037, viewport.h * 0.062))

/** The dot as the sun: down a slow curve and behind the hills, but never quite. There is always some of the dot to be seen. */
export function sun(t: number): PoseInput {
  const { x, y, w, h, picture } = town()
  const { hills, end } = picture
  const r = sunRadius()
  const way = [...picture.way, [EVENING.sun[1], end, hills + (r * 0.5) / h], [EVENING.flood[0], end, hills + (r * 0.6) / h]]
  // On a narrow window its way lies further left, or it would leave at the side.
  const aside = Math.min(0, viewport.w - r * 1.5 - (x + Math.max(...way.map((p) => p[1])) * w))
  let i = 0
  while (i < way.length - 2 && t > way[i + 1][0]) i++
  const [a, b] = [way[i], way[i + 1]]
  const u = unlerp(a[0], b[0], t)
  // Through every point without a stop: the direction there is the one between its neighbours.
  const along = (k: 1 | 2) => {
    const [p, q] = [way[Math.max(0, i - 1)], way[Math.min(way.length - 1, i + 2)]]
    const span = b[0] - a[0]
    const [m0, m1] = [((b[k] - p[k]) / (b[0] - p[0] || 1)) * span, ((q[k] - a[k]) / (q[0] - a[0] || 1)) * span]
    const v = 1 - u
    return a[k] * v * v * (1 + 2 * u) + b[k] * u * u * (1 + 2 * v) + m0 * u * v * v - m1 * u * u * v
  }
  const hot = smooth(unlerp(0.4, 1.05, t)) * (1 - smooth(unlerp(2.3, EVENING.flood[0], t)))
  return { x: x + aside + along(1) * w, y: y + along(2) * h, r, hot }
}

/** The sun swells behind the town until there is nothing but brick red. */
export function flood(k: number): PoseInput {
  const { w, h } = viewport
  const from = sun(EVENING.flood[0])
  const x = lerp(from.x, w * 0.5, ease.inOutSine(k))
  const y = lerp(from.y, h * 0.5, ease.inOutSine(k))
  const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 40
  return { x, y, r: lerp(from.r, reach, ease.inOutCubic(k)) }
}

/** How far the scene has come up, 0..1. */
export const lifted = (t: number) => ease.inOutSine(unlerp(EVENING.rise[0], EVENING.rise[1] * 0.92, Math.max(0, t)))

/** Everything the two panes need to know at one moment. */
export function eveningAt(t: number): Evening {
  const { x, y, w, h, picture } = town()
  const stage = viewport.h
  const light = sun(Math.max(t, EVENING.sun[0]))
  const [from, to] = EVENING.sun
  const sink = unlerp(EVENING.flood[0] + 0.16, EVENING.flood[1] - 0.04, t)
  // The town is nearer than the sky, so it comes up later and goes down faster.
  const drop = (1 - lifted(t)) * stage * 1.3 + ease.inQuad(sink) * stage * 0.86
  return {
    fit: { x, y, w, h },
    drop,
    sun: { x: light.x, y: light.y, glow: smooth(unlerp(0.3, 1.2, t)) * lerp(1, 0.12, smooth(unlerp(to - 0.42, to + 0.42, t))) },
    day: 1 - smooth(unlerp(from + 0.3, to + 0.1, t)),
    lamps: unlerp(EVENING.lamps[0], EVENING.lamps[1], t),
    paper: smooth(unlerp(EVENING.flood[0], EVENING.flood[0] + 0.26, t)),
    tower: picture.tower,
  }
}
