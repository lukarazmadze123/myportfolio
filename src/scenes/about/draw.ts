import type { PoseInput } from '@/engine/dot'
import { clamp, ease, lerp, smooth, unlerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'
import { BRIDGE, farCrest, ridgeCrest, TOWER, TOWER_LAMPS, TRACK, walker, WHEEL, type City, type Layer, type Tone } from './plan'

/** Moments of the day, in scene time. */
export const DAY = {
  rise: [0, 0.6],
  sunrise: [0.56, 1.16],
  noon: 1.62,
  sunset: [1.62, 2.34],
  lamps: [1.98, 2.56],
  flood: [2.72, 3.34],
} as const

type RGB = [number, number, number]
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const css = (c: RGB, alpha = 1) => `rgb(${c.map(Math.round).join(' ')} / ${alpha.toFixed(3)})`

/* ------------------------------------------------------------------ light */

/** The sky is one flat colour at any moment, like a poster. It starts as the paper of the last project. */
const SKY: [number, RGB][] = (
  [
    [0.54, '#141a3a'],
    [0.7, '#8a6a7e'],
    [0.86, '#e4bb9e'],
    [1.08, '#efe8dc'],
    [1.6, '#efe8dc'],
    [1.84, '#edcda6'],
    [2.0, '#cf927c'],
    [2.14, '#6d4157'],
    [2.32, '#3a2433'],
    [2.54, '#2a1a26'],
  ] as const
).map(([t, hex]) => [t, rgb(hex)])

export function setDawn(hex: string) {
  SKY[0][1] = rgb(hex)
}

function skyAt(t: number): RGB {
  let i = 0
  while (i < SKY.length - 2 && t > SKY[i + 1][0]) i++
  return mix(SKY[i][1], SKY[i + 1][1], unlerp(SKY[i][0], SKY[i + 1][0], t))
}
export const skyColor = (t: number) => css(skyAt(t))
/** When the sky is as far from black as from ivory: type and header change colour here. */
export const DAWN_INK = 0.71
export const DUSK_INK = 2.085

const night = (t: number) => 1 - smooth(unlerp(0.6, 1.06, t)) + smooth(unlerp(1.74, 2.36, t))

/** Every tone by day and by night. */
const TONES = Object.fromEntries(
  Object.entries({
    far: ['#d6ccbc', '#21151f'],
    ridge: ['#b9ad9b', '#150d14'],
    steel: ['#4b443d', '#0a0709'],
    hill: ['#a79b8a', '#100a0f'],
    slope: ['#8a7f70', '#0c080b'],
    fort: ['#6d6457', '#4a3429'],
    statue: ['#e6ddce', '#86705c'],
    tree: ['#4a443a', '#080607'],
    quay: ['#a29685', '#0e0a0c'],
    river: ['#d8cebe', '#120c12'],
    ripple: ['#efe8dc', '#241b24'],
    wall0: ['#ece4d6', '#1f1719'],
    wall1: ['#ddd2c1', '#1a1315'],
    wall2: ['#c9bca8', '#161012'],
    wall3: ['#b3a591', '#120d0f'],
    shade: ['#2b2119', '#000000'],
    roof0: ['#6f6559', '#0a0708'],
    roof1: ['#8f8475', '#0d090a'],
    glass: ['#4c443c', '#080506'],
    trim: ['#f7f2e8', '#2a1f1f'],
    post: ['#2d2824', '#050304'],
  }).map(([key, [day, dark]]) => [key, [rgb(day), rgb(dark)]]),
) as unknown as Record<Tone, [RGB, RGB]>

const LAMP: RGB = rgb('#ffd59a')
const BLACK: RGB = [6, 5, 5]
const IVORY: RGB = [239, 232, 220]

/** 1 when a lamp with this place in the evening is on. The town is still lit when the scene begins. */
const lamp = (t: number, at: number) =>
  Math.max(unlerp(0, 0.03, t - lerp(DAY.lamps[0], DAY.lamps[1], at)), 1 - unlerp(0, 0.05, t - lerp(0.56, 0.9, at)))

/* ------------------------------------------------------------------ camera */

/**
 * Poster units to pixels. A phone sees a part of the town and pans across it from Narikala to the tower.
 * A low, wide window sees more of the banks, so the hills never climb into the text.
 */
export function lens(t: number, sink = 0) {
  const { w, h, mobile } = viewport
  const s = mobile ? (h / 900) * 0.64 : Math.min(w / 1440, Math.max(h / 900, w / 1910))
  // The town is drawn further out on the left bank than on the right.
  const aside = mobile ? 0 : Math.max(0, w / 2 - 896 * s)
  const pan = smooth(unlerp(DAY.rise[1] * 0.4, 2.3, t))
  const center = mobile ? lerp(560, 1108, pan) : lerp(706, 734, pan)
  const up = ease.outCubic(unlerp(DAY.rise[0], DAY.rise[1], t))
  return {
    s,
    /** Pixel position of a point in a layer at a depth. */
    place: (depth: number) => {
      // The tower's hill is the reference: on it the composition is exact.
      const lag = 1 + (depth - 0.16) * (mobile ? 0.5 : 1.6)
      const mid = mobile ? 834 : 720
      const x = w / 2 + aside - (mid + (center - mid) * lag) * s
      const y = h - 900 * s + (1 - up) * h * (0.52 + depth * 0.62) + ease.inQuad(sink) * h * (0.62 + depth * 0.7)
      return { x, y }
    },
  }
}

/* ------------------------------------------------------------------ sun */

const track = (points: [number, number, number][]) => (t: number) => {
  let i = 0
  while (i < points.length - 2 && t > points[i + 1][0]) i++
  const [a, b] = [points[i], points[i + 1]]
  const p = points[Math.max(0, i - 1)]
  const q = points[Math.min(points.length - 1, i + 2)]
  const u = unlerp(a[0], b[0], t)
  const spline = (k: 1 | 2) => {
    const [m0, m1] = [((b[k] - p[k]) / (b[0] - p[0] || 1)) * (b[0] - a[0]), ((q[k] - a[k]) / (q[0] - a[0] || 1)) * (b[0] - a[0])]
    const v = 1 - u
    return a[k] * v * v * (1 + 2 * u) + b[k] * u * u * (1 + 2 * v) + m0 * u * v * v - m1 * u * u * v
  }
  return { x: spline(1), y: spline(2) }
}
/** It rests on the ridge for a moment, more than half of it in sight. */
const SUNRISE: [number, number, number][] = [
  [0.5, 778, ridgeCrest(778) - 10],
  [0.62, 790, ridgeCrest(790) - 18],
]
/** Up from behind the saddle, over the tower, down behind the far slope of Mtatsminda. */
const wide = track([
  ...SUNRISE,
  [1.16, 962, 262],
  [1.62, 1190, 214],
  [2.0, 1262, 352],
  [2.34, 1236, 556],
  [2.72, 1226, 588],
])
const narrow = track([
  ...SUNRISE,
  [1.16, 930, 330],
  [1.62, 1190, 262],
  [2.0, 1262, 372],
  [2.34, 1236, 556],
  [2.72, 1226, 588],
])

export const sunRadius = () => (viewport.mobile ? viewport.w * 0.088 : Math.min(viewport.w * 0.037, viewport.h * 0.062))

/** Out of the sentence and up into the night, where it hangs like a moon while the town comes up. */
export const moon = (): PoseInput =>
  viewport.mobile
    ? { x: viewport.w * 0.66, y: viewport.h * 0.36, r: 11 }
    : { x: viewport.w * 0.545, y: viewport.h * 0.34, r: 15 }

/** The dot as the sun. It moves with the hills it stands behind. */
export function sun(t: number): PoseInput {
  const { s, place } = lens(t)
  const o = place(0.16)
  const p = (viewport.mobile ? narrow : wide)(t)
  return { x: o.x + p.x * s, y: o.y + p.y * s, r: sunRadius() }
}

/** The sun swells behind the town until there is nothing but orange. */
export function flood(k: number): PoseInput {
  const { w, h } = viewport
  const from = sun(DAY.flood[0])
  const x = lerp(from.x, w * 0.5, ease.inOutSine(k))
  const y = lerp(from.y, h * 0.5, ease.inOutSine(k))
  const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 40
  return { x, y, r: lerp(from.r, reach, ease.inOutCubic(k)) }
}

/* ------------------------------------------------------------------ drawing */

export function drawCity(ctx: CanvasRenderingContext2D, city: City, t: number) {
  const { w, h, mobile } = viewport
  const sink = unlerp(DAY.flood[0] + 0.16, DAY.flood[1] - 0.04, t)
  const { s, place } = lens(t, sink)
  const sky = skyAt(t)
  const dark = night(t)
  ctx.clearRect(0, 0, w, h)
  if (sink >= 1) return

  // Behind a giant sun everything turns to black paper.
  const paper = unlerp(DAY.flood[0], DAY.flood[0] + 0.2, t)
  const tone = (name: Tone, air: number): RGB => mix(mix(mix(TONES[name][0], TONES[name][1], dark), sky, air), BLACK, paper * 0.85)
  const air = (depth: number) => lerp(0.42, 0, Math.sqrt(depth / 0.78)) * lerp(1, 0.45, dark)

  const inLayer = (depth: number, draw: () => void) => {
    const o = place(depth)
    ctx.save()
    ctx.translate(o.x, o.y)
    ctx.scale(s, s)
    draw()
    ctx.restore()
  }
  const paint = (layer: Layer) => {
    const a = air(layer.depth)
    for (const { tone: name, path } of layer.under) {
      ctx.fillStyle = name === 'shade' ? css(TONES.shade[0], lerp(0.2, 0.5, dark)) : css(tone(name, a))
      ctx.fill(path)
    }
    for (const light of layer.lights) {
      const on = lamp(t, light.at)
      if (on <= 0) continue
      ctx.fillStyle = css(mix(LAMP, sky, a * 0.5), on)
      ctx.fill(light.path)
    }
    for (const { tone: name, path } of layer.over) {
      ctx.fillStyle = name === 'shade' ? css(TONES.shade[0], lerp(0.2, 0.5, dark)) : css(tone(name, a))
      ctx.fill(path)
    }
  }

  for (const layer of city.layers) {
    inLayer(layer.depth, () => {
      if (layer.depth === 0.16) wheel(ctx, t, css(tone('steel', 0.1)), lamp(t, 0.2))
      paint(layer)
      if (layer.depth === 0.16) {
        car(ctx, t, css(mix(tone('wall0', 0), LAMP, lamp(t, 0.1))))
        lampsOfTheTower(ctx, t)
      }
    })
  }

  inLayer(0.86, () => {
    ctx.fillStyle = css(tone('river', 0.2))
    ctx.fillRect(-400, 796, 2200, 700)
    ctx.fillStyle = css(tone('ripple', 0))
    city.ripples.forEach((path, i) => {
      const slide = (i ? 1 : -1) * t * 46
      ctx.translate(slide, 0)
      ctx.fill(path)
      ctx.translate(-slide, 0)
    })
    // Lamps and windows of the embankment lie on the water as broken strokes.
    const on = lamp(t, 0.3)
    if (on > 0) {
      ctx.fillStyle = css(LAMP, 0.5 * on)
      for (let i = 0; i < 27; i++) {
        const x = -310 + i * 76 - 20
        for (let k = 0; k < 6; k++) {
          const reach = 5 + ((i * 7 + k * 5) % 9)
          ctx.fillRect(x - reach / 2 + Math.sin(i * 3 + k * 2 + t * 9) * 3, 801 + k * 11 + ((i * 3) % 5), reach * (1 - k * 0.1), 1.5)
        }
      }
    }
  })

  inLayer(1, () => {
    const { skin, net, edge, deck, lamps } = city.bridge
    ctx.lineJoin = 'round'
    ctx.fillStyle = css(mix(IVORY, BLACK, dark * 0.75), lerp(0.5, 0.34, dark))
    ctx.fill(skin)
    const line = mix(mix([44, 38, 34], IVORY, smooth(unlerp(0.35, 0.9, dark)) * 0.62), BLACK, paper)
    ctx.strokeStyle = css(line, 0.86)
    ctx.lineWidth = mobile ? 1.15 : 0.85
    ctx.stroke(net)
    ctx.lineWidth = mobile ? 2.1 : 1.7
    ctx.stroke(edge)
    ctx.fillStyle = css(mix(mix([44, 38, 34], [58, 47, 44], dark), BLACK, paper))
    ctx.beginPath()
    for (let i = 0; i < 9; i++) {
      const way = i % 2 ? 1 : -1
      const u = ((((i * 0.237 + 0.1 + way * t * 0.085) % 1) + 1) % 1) * 1.8 - 0.9
      walker(ctx, BRIDGE.x(u), BRIDGE.deck(u), t * 60 + i * 2)
    }
    ctx.fill()
    ctx.fill(deck)
    // Lights run along the canopy, from one bank to the other.
    const lit = unlerp(DAY.lamps[0] + 0.1, DAY.lamps[1] + 0.06, t)
    if (lit > 0 && paper < 1) {
      ctx.fillStyle = css(LAMP, 1 - paper)
      ctx.beginPath()
      for (const [x, y] of lamps) {
        const u = (x - BRIDGE.x(-1)) / (BRIDGE.x(1) - BRIDGE.x(-1))
        const on = clamp((lit * 1.25 - u) * 9)
        if (on <= 0) continue
        const r = (mobile ? 1.7 : 1.35) * on * (0.72 + 0.5 * Math.sin(u * 40 - t * 26))
        ctx.moveTo(x + r, y)
        ctx.arc(x, y, r, 0, 7)
      }
      ctx.fill()
    }
  })
}

function wheel(ctx: CanvasRenderingContext2D, t: number, color: string, lit: number) {
  const { x, y, r } = WHEEL
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.moveTo(x - 10, y + r + 8)
  ctx.lineTo(x, y)
  ctx.lineTo(x + 10, y + r + 8)
  ctx.stroke()
  ctx.lineWidth = 0.7
  ctx.beginPath()
  const cars = 14
  for (let i = 0; i < cars; i++) {
    const a = (i / cars) * Math.PI * 2 + t * 1.4
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
  }
  ctx.stroke()
  ctx.fillStyle = lit > 0 ? css(mix(LAMP, LAMP, 1), Math.max(0.0, lit)) : color
  ctx.beginPath()
  for (let i = 0; i < cars; i++) {
    const a = (i / cars) * Math.PI * 2 + t * 1.4
    const [cx, cy] = [x + Math.cos(a) * r, y + Math.sin(a) * r]
    ctx.moveTo(cx + 1.7, cy)
    ctx.arc(cx, cy, 1.7, 0, 7)
  }
  ctx.fill()
}

/** The funicular climbs while the sun is up. */
function car(ctx: CanvasRenderingContext2D, t: number, color: string) {
  const [[ax, ay], [bx, by]] = TRACK
  const k = ease.inOutSine(unlerp(0.7, 2.5, t))
  const [x, y] = [lerp(bx, ax, k) + 2, lerp(by, ay, k)]
  ctx.fillStyle = color
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(Math.atan2(by - ay, bx - ax))
  ctx.fillRect(-5.5, -2.7, 11, 5.4)
  ctx.restore()
}

function lampsOfTheTower(ctx: CanvasRenderingContext2D, t: number) {
  const evening = unlerp(DAY.lamps[0] + 0.06, DAY.lamps[1], t)
  const dawn = 1 - unlerp(0.6, 0.84, t)
  if (evening <= 0 && dawn <= 0) return
  ctx.fillStyle = css(LAMP)
  ctx.beginPath()
  for (const [x, y] of TOWER_LAMPS) {
    // They climb from the hill to the tip of the mast.
    const height = (TOWER.y - y) / TOWER.h
    const on = Math.max(clamp((evening * 1.1 - height) * 12), dawn)
    if (on <= 0) continue
    const r = 1.7 * on
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, 7)
  }
  ctx.fill()
}

/** Lowest free height above the skyline, for tests and layout. */
export const skyline = (x: number) => Math.min(farCrest(x), ridgeCrest(x))
