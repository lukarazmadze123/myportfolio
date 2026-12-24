import { Matrix4, PerspectiveCamera, Vector3 } from 'three'
import map from '@/content/map.json'
import { ease, lerp, smooth, unlerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'
import type { Shot } from '@/gl/map'

/**
 * The road from Tbilisi to Gergeti on a map with real mountains: where the camera looks from at each moment of
 * the scene, where the dot is, and the names on the places. Lengths are kilometres, x east, y north, z up.
 */
const { places, sites, route } = map

/** When the dot reaches each place, in scene time. */
export const ARRIVE = [0.98, 1.6, 2.2, 2.85, 3.4, 3.85]

/* ------------------------------------------------------------------ along the road */

const reach = [0]
for (let i = 1; i < route.length; i++) reach.push(reach[i - 1] + Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]))
const KM = reach[reach.length - 1]

/** How far along the road each place lies, in kilometres. */
const milestones = places.map((p) => {
  const far = (i: number) => Math.hypot(route[i][0] - p.x, route[i][1] - p.y)
  let best = 0
  for (let i = 0; i < route.length; i++) if (far(i) < far(best)) best = i
  return reach[best]
})
milestones[0] = 0
milestones[milestones.length - 1] = KM

/** A point of the road, so many kilometres from its start. */
function onRoad(km: number): [number, number, number] {
  let [lo, hi] = [0, reach.length - 2]
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (reach[mid] <= km) lo = mid
    else hi = mid - 1
  }
  const k = unlerp(reach[lo], reach[lo + 1], km)
  const [a, b] = [route[lo], route[lo + 1]]
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
}

/** Smooth curve through given points that never overshoots them. */
function through(xs: number[], ys: number[]) {
  const n = xs.length
  const slope = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]))
  const m = xs.map((_, i) => (i === 0 || i === n - 1 ? 0 : slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])))
  return (x: number) => {
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n - 1]) return ys[n - 1]
    let i = 0
    while (x > xs[i + 1]) i++
    const h = xs[i + 1] - xs[i]
    const t = (x - xs[i]) / h
    const u = 1 - t
    return ys[i] * u * u * (1 + 2 * t) + ys[i + 1] * t * t * (1 + 2 * u) + m[i] * h * t * u * u - m[i + 1] * h * t * t * u
  }
}
const travelled = through(ARRIVE, milestones)

/* ------------------------------------------------------------------ the camera */

interface Key {
  t: number
  /** What it looks at. */
  look: [number, number, number]
  /** How far away it is, how steeply it looks down, and which way: degrees, 0 is north, clockwise. */
  far: number
  pitch: number
  head: number
  /** How much lower than usual what it looks at stands, as a share of the height: room for the summit above. */
  low?: number
}

/** From above the whole way, down to each place, and at the end a step back to see the mountain. */
const KEYS: Key[] = [
  { t: 0.2, look: [0, 63, 1], far: 175, pitch: 56, head: -4 },
  { t: ARRIVE[0], look: [11.9, 8.4, 0.95], far: 9, pitch: 24, head: -62 },
  { t: ARRIVE[1], look: [6.3, 24.6, 0.9], far: 7.6, pitch: 25, head: -34 },
  { t: ARRIVE[2], look: [4.4, 60.7, 1.45], far: 8, pitch: 22, head: 8 },
  { t: ARRIVE[3], look: [-14.3, 95.7, 3.9], far: 9, pitch: 24, head: -28 },
  { t: ARRIVE[4], look: [-1.85, 115.4, 3.3], far: 5, pitch: 29, head: -6 },
  // Low beside the church, looking slightly up at Kazbek behind it.
  { t: ARRIVE[5], look: [-2.45, 115.86, 4.02], far: 3.1, pitch: -2, head: -69, low: 0.09 },
  { t: 5.1, look: [-2.45, 115.86, 4.02], far: 2.8, pitch: -3, head: -63, low: 0.09 },
]

const T = KEYS.map((k) => k.t)
/** The look is carried by the road: what is kept is how far from the dot it looks. */
const OFFSET = [0, 1, 2].map((axis) =>
  through(
    T,
    KEYS.map((k) => k.look[axis] - onRoad(travelled(k.t))[axis]),
  ),
)
const FAR = through(
  T,
  KEYS.map((k) => Math.log(k.far)),
)
const PITCH = through(
  T,
  KEYS.map((k) => k.pitch),
)
const HEAD = through(
  T,
  KEYS.map((k) => k.head),
)
const LOW = through(
  T,
  KEYS.map((k) => k.low ?? 0),
)

/** On the long stretches between two places the camera draws back and comes down again. */
function bump(t: number) {
  for (let i = 0; i < ARRIVE.length - 1; i++) {
    if (t <= ARRIVE[i] || t >= ARRIVE[i + 1]) continue
    const s = ease.inOutSine((t - ARRIVE[i]) / (ARRIVE[i + 1] - ARRIVE[i]))
    return 1 + Math.sin(Math.PI * s) * Math.min(1.15, (milestones[i + 1] - milestones[i]) / 42)
  }
  return 1
}

const camera = new PerspectiveCamera()
camera.up.set(0, 0, 1)

/** Where the visitor looks from, -1..1 each way: the camera leans a little with the pointer. */
export const lean = { x: 0, y: 0 }

interface Frame {
  w: number
  h: number
}

/** Without motion the map is a picture of this moment, and the camera frames that picture, not the screen. */
export const STILL_AT = 4.4
export const STILL_SIZE = { wide: { w: 1600, h: 900 }, tall: { w: 900, h: 1100 } } // as scripts/stills.mjs takes them

/** Where a point of the picture lands on the screen, when the picture covers its place. */
function covering() {
  const tall = viewport.w <= viewport.h
  const size = tall ? STILL_SIZE.tall : STILL_SIZE.wide
  const box = { w: viewport.w, h: tall ? viewport.h * 0.7 : viewport.h }
  const scale = Math.max(box.w / size.w, box.h / size.h)
  return { size, tall, map: (x: number, y: number) => ({ x: x * scale + (box.w - size.w * scale) / 2, y: y * scale + (box.h - size.h * scale) / 2 }) }
}

/**
 * How far from the dot the camera looks. On the way down from the overview this keeps pace with the zoom:
 * moving sideways any slower would let Tbilisi, and the dot with it, slide out of the picture.
 */
function aside(t: number, axis: number) {
  if (t >= ARRIVE[0]) return OFFSET[axis](t)
  const [high, low] = KEYS
  return lerp(OFFSET[axis](low.t), OFFSET[axis](high.t), unlerp(low.far, high.far, Math.exp(FAR(t))))
}

/** Puts the camera where it is at this moment, for a picture of this size. */
function aim(t: number, { w, h }: Frame, narrow: boolean) {
  const at = onRoad(travelled(t))
  const look = [0, 1, 2].map((axis) => at[axis] + aside(t, axis))
  const drawn = bump(t)
  // A narrow screen stands further back, except at the end, where the hillside behind the camera is close.
  const back = narrow ? lerp(1.4, 1.04, smooth(unlerp(ARRIVE[4], ARRIVE[5], t))) : 1
  const far = Math.exp(FAR(t)) * drawn * back
  // Drawing back it also rises, so the valley the road runs in stays in sight.
  const pitch = ((PITCH(t) + (drawn - 1) * 16 - lean.y * 1.4) * Math.PI) / 180
  const head = ((HEAD(t) + lean.x * 2.6) * Math.PI) / 180
  camera.fov = narrow ? 44 : 34
  camera.aspect = w / h
  camera.near = far * 0.05
  camera.far = far * 40 + 250
  camera.position.set(look[0] - Math.sin(head) * Math.cos(pitch) * far, look[1] - Math.cos(head) * Math.cos(pitch) * far, look[2] + Math.sin(pitch) * far)
  camera.lookAt(look[0], look[1], look[2])
  // What it looks at stands beside the words, not behind them: to the right of them, or above them on a phone.
  const settled = smooth(unlerp(0.3, ARRIVE[0], t))
  const cx = narrow ? 0.5 : lerp(0.52, 0.62, settled)
  const cy = (narrow ? lerp(0.45, 0.4, settled) : lerp(0.52, 0.6, settled)) + LOW(t)
  camera.setViewOffset(w, h, (0.5 - cx) * w, (0.5 - cy) * h, w, h)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  return { far }
}

const point = new Vector3()
/** A point of the map on the picture, or nothing when it is behind the camera. */
function onPicture(p: readonly number[], { w, h }: Frame) {
  point.set(p[0], p[1], p[2]).applyMatrix4(camera.matrixWorldInverse)
  if (point.z >= -camera.near) return null
  point.applyMatrix4(camera.projectionMatrix)
  return { x: ((point.x + 1) / 2) * w, y: ((1 - point.y) / 2) * h }
}

/** The picture that the camera takes now: the screen, or without motion the still picture that covers it. */
function view(t: number) {
  if (viewport.still) {
    const still = covering()
    aim(STILL_AT, still.size, still.tall)
    return (p: readonly number[]) => {
      const q = onPicture(p, still.size)
      return q && still.map(q.x, q.y)
    }
  }
  const screen = { w: viewport.w, h: viewport.h }
  aim(t, screen, viewport.mobile)
  return (p: readonly number[]) => onPicture(p, screen)
}

/** What the graphics card needs for one frame. */
export function shot(t: number, size: Frame = { w: viewport.w, h: viewport.h }, narrow = viewport.mobile): Shot {
  const { far } = aim(t, size, narrow)
  const matrix = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  return {
    matrix: new Float32Array(matrix.elements),
    back: new Float32Array(matrix.clone().invert().elements),
    eye: [camera.position.x, camera.position.y, camera.position.z],
    far,
    travelled: travelled(t),
    shade: { words: narrow ? 0 : 0.62 * smooth(unlerp(0.45, 0.8, t)), links: 0.5 },
  }
}

/** Where the dot is, on the road. */
export function here(t: number) {
  const project = view(t)
  const p = onRoad(travelled(viewport.still ? STILL_AT : t))
  return project([p[0], p[1], p[2] + 0.06]) ?? { x: viewport.w / 2, y: viewport.h / 2 }
}

/* ------------------------------------------------------------------ the names */

const PAPER = '238, 240, 232'
const DARK = '18, 26, 23'

export interface Type {
  display: string
  sans: string
}

/** How high over its place each name stands, above the landmark, in kilometres. */
const LIFT = [1.15, 0.9, 0.75, 0.6, 0.45, 1.05]

interface Tag {
  name: string
  note: string
  foot: readonly number[]
  lift: number
  /** How much it matters now, 0..1. */
  weight: number
  /** To stand beside its place instead of over it: how far to the side and down, in pixels. */
  beside?: [number, number]
}

const boxes: [number, number, number, number][] = []

function tag(ctx: CanvasRenderingContext2D, project: (p: readonly number[]) => { x: number; y: number } | null, { name, note, foot, lift, weight, beside }: Tag, type: Type, floor: number) {
  const base = project(foot)
  const head = beside ? base && { x: base.x + beside[0], y: base.y + beside[1] } : project([foot[0], foot[1], foot[2] + lift])
  if (!base || !head || weight <= 0.02) return
  const size = Math.round(lerp(14, viewport.mobile ? 19 : 24, weight))
  const small = Math.max(12, Math.round(size * 0.58))
  ctx.font = `600 ${size}px ${type.display}`
  const wide = ctx.measureText(name).width
  ctx.font = `400 ${small}px ${type.sans}`
  const w = Math.max(wide, ctx.measureText(note).width) + 22
  const h = size + small + 18
  const aside = beside ? Math.sign(beside[0]) : 0
  const x = Math.min(Math.max(head.x - w / 2 + (aside * w) / 2, 8), viewport.w - w - 8)
  const y = beside ? head.y - h / 2 : head.y - h
  if (x + w < 0 || x > viewport.w || y < 56 || y + h > floor) return
  // The one that matters most is drawn first; a name that would lie on it stays away.
  if (boxes.some(([a, b, c, d]) => x < c + 6 && x + w > a - 6 && y < d + 6 && y + h > b - 6)) return
  boxes.push([x, y, x + w, y + h])
  ctx.globalAlpha = lerp(0.62, 1, weight)
  ctx.strokeStyle = `rgba(${PAPER}, 0.85)`
  ctx.lineWidth = 1
  ctx.beginPath()
  if (beside) ctx.moveTo(aside < 0 ? x + w : x, head.y)
  else ctx.moveTo(head.x, y + h)
  ctx.lineTo(base.x, base.y)
  ctx.stroke()
  ctx.fillStyle = `rgba(${DARK}, 0.82)`
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 8)
  ctx.fill()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = `rgb(${PAPER})`
  ctx.font = `600 ${size}px ${type.display}`
  ctx.fillText(name, x + 11, y + 6 + size * 0.92)
  ctx.fillStyle = `rgba(${PAPER}, 0.72)`
  ctx.font = `400 ${small}px ${type.sans}`
  ctx.fillText(note, x + 11, y + size + small + 8)
  ctx.globalAlpha = 1
}

/** The names over the map, the ground under the words on a phone, and whose data the map is. */
export function drawNames(ctx: CanvasRenderingContext2D, t: number, type: Type) {
  const { w, h, mobile, sill, still } = viewport
  const project = view(t)
  const moment = still ? STILL_AT : t
  const floor = mobile ? h - sill - 6 : h
  ctx.clearRect(0, 0, w, h)
  if (mobile) {
    const fade = ctx.createLinearGradient(0, h - sill - 90, 0, h - sill + 8)
    fade.addColorStop(0, 'rgba(18, 24, 26, 0)')
    fade.addColorStop(1, '#12181a')
    ctx.fillStyle = fade
    ctx.fillRect(0, h - sill - 90, w, 98)
    ctx.fillStyle = '#12181a'
    ctx.fillRect(0, h - sill + 8, w, sill)
  }
  boxes.length = 0
  if (!mobile && !still) {
    // The words of the page keep their room.
    boxes.push([0, 0, w * 0.46 * smooth(unlerp(0.45, 0.8, t)), h * 0.4])
  }
  // The newest place first.
  const current = ARRIVE.reduce((best, at, i) => (moment >= at - 0.32 ? i : best), 0)
  const order = places.map((_, i) => i).sort((a, b) => Math.abs(a - current) - Math.abs(b - current))
  const overview = 1 - smooth(unlerp(0.45, ARRIVE[0] - 0.1, moment))
  // At the end the camera is close: the names stand beside the church and the summit, not across them.
  const close = smooth(unlerp(ARRIVE[4] + 0.2, ARRIVE[5], moment))
  const mountain = smooth(unlerp(ARRIVE[4] + 0.1, ARRIVE[5], moment))
  for (const i of order) {
    const place = places[i]
    const near = i === current ? 1 : Math.abs(i - current) === 1 ? 0.3 : 0
    const weight = lerp(near, 0.42, overview)
    const note = `${place.metres.toLocaleString('en')} m`
    if (i === places.length - 1 && close > 0.5) {
      // The church's own width on the screen, to stand clear of it.
      const right = camera.matrixWorld.elements
      const wall = [sites.gergeti[0], sites.gergeti[1], sites.gergeti[2] + 0.12]
      const [mid, edge] = [project(wall), project([wall[0] - right[0] * 0.55, wall[1] - right[1] * 0.55, wall[2]])]
      if (mid && edge) tag(ctx, project, { name: place.name, note, foot: [wall[0] - right[0] * 0.36, wall[1] - right[1] * 0.36, wall[2]], lift: 0, weight, beside: [-Math.abs(mid.x - edge.x) * 0.45, mobile ? -34 : -8] }, type, floor)
      continue
    }
    tag(ctx, project, { name: place.name, note, foot: [place.x, place.y, place.z], lift: lerp(LIFT[i], 9, overview), weight }, type, floor)
  }
  if (mountain > 0) tag(ctx, project, { name: 'Kazbek', note: '5,054 m', foot: sites.kazbek, lift: 0, weight: mountain * 0.8, beside: [mobile ? 26 : 90, mobile ? 22 : 30] }, type, floor)

  ctx.font = `400 11px ${type.sans}`
  ctx.textAlign = 'right'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = `rgba(${PAPER}, 0.62)`
  ctx.shadowColor = `rgba(${DARK}, 0.9)`
  ctx.shadowBlur = 4
  ctx.fillText('Map data © OpenStreetMap contributors, ESA WorldCover', w - 10, mobile ? h - sill - 8 : h - 10)
  ctx.shadowBlur = 0
}
