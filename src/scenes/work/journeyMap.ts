import geo from '@/content/geo.json'
import { clamp, ease, lerp, smooth, unlerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'

/**
 * A flight over real ground: 32 slices of the Caucasus between Tbilisi and Kazbek, 4 km apart,
 * seen by a camera that follows the road north. Near slices move fast, far ones hardly at all.
 */
const { ridges, half, step, strip, road, places, peak } = geo.journey

/** When the dot reaches each place, in scene time. */
export const ARRIVE = [0.98, 1.24, 1.66, 2.1, 2.52, 2.74]
/** Heights are stretched, the way every drawn map of mountains does it. */
const TALL = 2.7
/** Where permanent snow begins, in metres. */
const SNOW = 3350

/** Which screen surfaces at which place, and where on the screen it does (share of the width). */
const SCREENS = [
  { place: 1, wide: 0.845, narrow: 0.7 },
  { place: 2, wide: 0.45, narrow: 0.31 },
  { place: 3, wide: 0.845, narrow: 0.69 },
]

/* ------------------------------------------------------------------ the road */

const reach = [0]
for (let i = 1; i < road.length; i++) reach.push(reach[i - 1] + Math.hypot(road[i][0] - road[i - 1][0], road[i][1] - road[i - 1][1]))

/** How far along the road each place lies. */
const milestones = places.map((p) => {
  let best = 0
  for (let i = 0; i < road.length; i++) if (Math.hypot(road[i][0] - p.x, road[i][1] - p.y) < Math.hypot(road[best][0] - p.x, road[best][1] - p.y)) best = i
  return reach[best]
})
milestones[0] = 0
milestones[milestones.length - 1] = reach[reach.length - 1]

/** Smooth curve through given points that never overshoots them. */
function through(xs: number[], ys: number[]) {
  const n = xs.length
  const slope = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]))
  const m = xs.map((_, i) => (i === 0 || i === n - 1 ? 0 : slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])))
  m[0] = slope[0] * 0.6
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
const north = through(ARRIVE, places.map((p) => p.y))
const east = through(ARRIVE, places.map((p) => p.x))

function onRoad(distance: number) {
  let i = 1
  while (i < reach.length - 1 && reach[i] < distance) i++
  const t = unlerp(reach[i - 1], reach[i], distance)
  const [a, b] = [road[i - 1], road[i]]
  return { x: lerp(a[0], b[0], t), y: lerp(a[1], b[1], t), z: lerp(a[2], b[2], t), index: i }
}

/* ------------------------------------------------------------------ the camera */

function cameraAt(t: number) {
  const { w, h, mobile } = viewport
  // The mountains are as high as the window allows, a wider one shows more of them.
  const f = mobile ? h * 0.92 : clamp(w * 1.08, h * 1.5, h * 1.728)
  const end = smooth(unlerp(ARRIVE[3], ARRIVE[5], t))
  const back = lerp(36, 33, end)
  const y = north(t) - back
  // The road stays right of the copy. At the end it moves over, to leave room for Kazbek in the west.
  const shift = ((mobile ? lerp(0, 0.2, end) : lerp(0.17, 0.25, end)) * w * back) / f
  return { f, y, x: east(t) - shift, z: lerp(8.2, 7.4, end), cx: w / 2, horizon: h * (mobile ? lerp(0.5, 0.56, end) : lerp(0.545, 0.595, end)) }
}
type Camera = ReturnType<typeof cameraAt>

const see = (c: Camera, x: number, y: number, metres: number) => {
  const d = Math.max(0.5, y - c.y)
  const k = c.f / d
  return { x: c.cx + (x - c.x) * k, y: c.horizon - ((metres / 1000) * TALL - c.z) * k, k }
}

/** Where the dot is, on the road. */
export function here(t: number) {
  const p = onRoad(travelled(t))
  return see(cameraAt(t), p.x, p.y, p.z)
}

/* ------------------------------------------------------------------ colour */

const NEAR = [30, 37, 40]
const FAR = [201, 206, 200]
const SNOW_NEAR = [240, 240, 234]
const SNOW_FAR = [224, 227, 221]
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join()})`
/** Air between you and the mountain. */
const haze = (d: number) => 1 - Math.exp(-Math.max(0, d - 14) / 46)

/* ------------------------------------------------------------------ drawing */

export interface JourneyArt {
  serif: string
  sans: string
  images: (HTMLImageElement | null)[]
  titles: string[]
}

export function drawJourney(ctx: CanvasRenderingContext2D, t: number, art: JourneyArt) {
  const { w, h, mobile } = viewport
  const c = cameraAt(t)
  const gone = travelled(t)
  const now = onRoad(gone)
  const stride = mobile ? 2 : 1
  ctx.clearRect(0, 0, w, h)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  // Hills between the camera and the dot open like a valley, so the road never gets lost behind them.
  const spot = see(c, now.x, now.y, now.z)
  const own = Math.floor(now.y / strip)
  const roof = (x: number, r: number) => {
    const at = (x - c.cx) / 40 + c.x * 3
    const rough = Math.sin(at * 1.3 + r) * 5 + Math.sin(at * 3.1 + r * 2.4) * 3.5
    return spot.y + (mobile ? 16 : 26) + rough - Math.max(0, Math.abs(x - spot.x) - (mobile ? 34 : 80)) * (0.36 + 0.05 * Math.sin(r * 1.9))
  }

  // The text stands in the sky on the left. The mountains under it keep lower than they are.
  const relief = (x: number) => (mobile ? 1 : lerp(0.78, 1, smooth(unlerp(w * 0.12, w * 0.5, x))))

  // The first two slices lie south of Tbilisi, behind the traveller.
  for (let r = ridges.length - 1; r >= 2; r--) {
    const y = r * strip + strip / 2
    const d = y - c.y
    if (d < 4.5) break
    const line = ridges[r]
    const k = c.f / d
    const first = Math.max(0, Math.floor(((-c.cx / k + c.x + half) / step - 1) / stride) * stride)
    const last = Math.min(line.length - 1, Math.ceil((w - c.cx) / k / step + (c.x + half) / step) + stride)
    const px = (i: number) => c.cx + (i * step - half - c.x) * k
    const py = (i: number, z = line[i]) => {
      const up = ((z / 1000) * TALL - c.z) * k
      return c.horizon - (up > 0 ? up * relief(px(i)) : up)
    }
    const valley = r < own
    const crest = (i: number) => (valley ? Math.max(py(i), roof(px(i), r)) : py(i))
    const air = haze(d)

    // Very wide windows look past the measured strip far away. The ground goes on level there.
    const [west, east] = [Math.min(px(first), -2), Math.max(px(last), w + 2)]
    ctx.beginPath()
    ctx.moveTo(west, h + 2)
    ctx.lineTo(west, crest(first))
    for (let i = first; i <= last; i += stride) ctx.lineTo(px(i), crest(i))
    ctx.lineTo(east, crest(last))
    ctx.lineTo(east, h + 2)
    ctx.closePath()
    ctx.fillStyle = mix(NEAR, FAR, air)
    ctx.fill()

    // Snow keeps to the heights, with an uneven lower edge.
    let open = false
    for (let i = first; i <= last; i += 1) {
      const edge = SNOW + 240 * Math.sin(i * 1.7 + r) + 170 * Math.sin(i * 3.9 + r * 2.3)
      if (line[i] > edge && !open && !(valley && roof(px(i), r) > py(i))) {
        open = true
        ctx.beginPath()
        ctx.moveTo(px(i - 0.5), py(i, edge))
      }
      if (open) ctx.lineTo(px(i), py(i))
      if (open && (line[i] <= edge || i === last || (valley && roof(px(i), r) > py(i)))) {
        for (let j = i; j > first; j--) {
          const back = SNOW + 240 * Math.sin(j * 1.7 + r) + 170 * Math.sin(j * 3.9 + r * 2.3)
          if (line[j] <= back && j !== i) break
          ctx.lineTo(px(j), py(j, Math.min(line[j], back)))
        }
        ctx.closePath()
        ctx.fillStyle = mix(SNOW_NEAR, SNOW_FAR, air)
        ctx.fill()
        open = false
      }
    }

    // A pale crest separates one slice from the next.
    ctx.beginPath()
    for (let i = first; i <= last; i += stride) ctx.lineTo(px(i), crest(i))
    ctx.strokeStyle = mix([112, 122, 124], [226, 229, 224], air)
    ctx.lineWidth = mobile ? 0.7 : 0.9
    ctx.stroke()

    drawRoad(ctx, c, r, now.index, now, mobile)
    drawStops(ctx, c, r, t, art)
  }
  drawNames(ctx, c, t, art)
}

function drawRoad(ctx: CanvasRenderingContext2D, c: Camera, r: number, upTo: number, now: { x: number; y: number; z: number }, mobile: boolean) {
  const [south, northEdge] = [r * strip, (r + 1) * strip]
  let drawing = false
  ctx.beginPath()
  for (let i = 1; i <= upTo && i < road.length; i++) {
    const [a, b] = [road[i - 1], i === upTo ? [now.x, now.y, now.z] : road[i]]
    const mid = (a[1] + b[1]) / 2
    if (mid < south || mid >= northEdge) {
      drawing = false
      continue
    }
    const from = see(c, a[0], a[1], a[2])
    const to = see(c, b[0], b[1], b[2])
    if (!drawing) ctx.moveTo(from.x, from.y)
    if (i === upTo) ctx.lineTo(to.x, to.y)
    else ctx.quadraticCurveTo(from.x, from.y, (from.x + to.x) / 2, (from.y + to.y) / 2)
    drawing = true
  }
  ctx.strokeStyle = '#d98a5b'
  ctx.lineWidth = mobile ? 2.2 : 3
  ctx.stroke()
}

/** Screens stand a few kilometres behind their place, so the hill in between covers their feet. */
const BEHIND = 7

function drawStops(ctx: CanvasRenderingContext2D, c: Camera, r: number, t: number, art: JourneyArt) {
  const { w, h, mobile } = viewport
  SCREENS.forEach((stop, index) => {
    const place = places[stop.place]
    if (Math.floor((place.y + BEHIND) / strip) !== r) return
    const on = ARRIVE[stop.place]
    const rise = ease.outCubic(unlerp(on - 0.17, on + 0.01, t)) * (1 - ease.inQuad(unlerp(on + 0.1, on + 0.23, t)))
    if (rise <= 0) return
    // Anchored to the ground where it looks best at the moment the dot arrives.
    const then = cameraAt(on)
    const d = place.y + BEHIND - then.y
    const x = then.x + ((mobile ? stop.narrow : stop.wide) * w - then.cx) * (d / then.f)
    const size = ((mobile ? 0.54 * w : Math.min(0.27 * w, 0.432 * h)) * d) / then.f
    const foot = see(c, x, place.y + BEHIND, place.z)
    drawScreen(ctx, foot.x, foot.y - 0.07 * size * foot.k, size * foot.k, rise, index, stop.place, art)
  })
  const last = places[places.length - 1]
  if (Math.floor(last.y / strip) === r) {
    const p = see(c, last.x + (viewport.mobile ? 2.3 : 2), last.y, last.z)
    drawChurch(ctx, p.x, p.y + 2, p.k * 1.75, unlerp(ARRIVE[4] - 0.1, ARRIVE[4] + 0.1, t))
  }
}

/** How far under its place each name hangs, in its own size: the road leaves to the north, so upwards on the screen. */
const HANG = [1.2, 1.9, 1.3, 1.3, 1.5, 0]

/** Names lie over everything, like the dot that reads them out. */
function drawNames(ctx: CanvasRenderingContext2D, c: Camera, t: number, art: JourneyArt) {
  const { w, h, mobile } = viewport
  const size = mobile ? 18 : clamp(w * 0.0185, 21, 34)
  places.forEach((place, i) => {
    // Each name is gone before the next one comes.
    const gone = Math.min(ARRIVE[i] + 0.3, (ARRIVE[i + 1] ?? Infinity) - 0.05)
    const shown = ease.outCubic(unlerp(ARRIVE[i] - 0.06, ARRIVE[i] + 0.02, t)) * (1 - unlerp(gone - 0.14, gone, t))
    if (shown <= 0) return
    const p = see(c, place.x, place.y, place.z)
    if (p.y > h * 1.1) return
    // On the side away from the screen that surfaces here.
    const right = i === 0
    const x = p.x + (right ? 1 : -1) * lerp(mobile ? 8 : 12, mobile ? 17 : 26, shown)
    const y = p.y + size * HANG[i]
    ctx.globalAlpha = shown
    ctx.fillStyle = '#f4f2eb'
    ctx.textAlign = right ? 'left' : 'right'
    ctx.textBaseline = 'middle'
    ctx.font = `500 ${size}px ${art.serif}`
    ctx.fillText(place.name, x, y)
    ctx.font = `400 ${Math.max(13, size * 0.62)}px ${art.sans}`
    ctx.fillText(`${place.z.toLocaleString('en')} m`, x, y + size * 1.02)
    ctx.globalAlpha = 1
  })
}

/** A page of the platform, surfacing from behind the hill in front of it. Drawn, not photographed. */
function drawScreen(ctx: CanvasRenderingContext2D, x: number, foot: number, width: number, rise: number, index: number, place: number, art: JourneyArt) {
  const height = width * 0.64
  const top = foot - height * rise
  const left = x - width / 2
  ctx.save()
  ctx.beginPath()
  ctx.rect(left - 2, top - 2, width + 4, height * rise + 2)
  ctx.clip()
  ctx.fillStyle = '#f4f2eb'
  ctx.fillRect(left, top, width, height)
  const image = art.images[index]
  if (image) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
    ctx.beginPath()
    ctx.rect(left, top, width, height)
    ctx.clip()
    ctx.drawImage(image, left + (width - image.naturalWidth * scale) / 2, top, image.naturalWidth * scale, image.naturalHeight * scale)
    ctx.restore()
    return
  }
  const u = width / 100
  // Bar with the name, and three lines where a menu would be.
  ctx.fillStyle = '#22292c'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.font = `500 ${4.2 * u}px ${art.serif}`
  ctx.fillText('GeoWay', left + 5 * u, top + 5.2 * u)
  for (let i = 0; i < 3; i++) ctx.fillRect(left + (74 + i * 8) * u, top + 5 * u, 5 * u, Math.max(0.6, 0.35 * u))
  // The picture on the page is the view from this very place.
  const [picTop, picH] = [top + 10 * u, 34 * u]
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, picTop, width, picH)
  ctx.clip()
  ctx.fillStyle = '#cf9a74'
  ctx.fillRect(left, picTop, width, picH)
  const base = Math.floor(places[place].y / strip)
  const tones = ['#a0603d', '#6b4a3a', '#394144', '#22292c']
  for (let layer = 3; layer >= 0; layer--) {
    const line = ridges[Math.min(ridges.length - 1, base + layer * 2 + 1)]
    const middle = Math.round((places[place].x + half) / step)
    const span = 22
    let low = Infinity
    let high = 0
    for (let i = -span; i <= span; i++) {
      const z = line[clamp(middle + i, 0, line.length - 1)]
      low = Math.min(low, z)
      high = Math.max(high, z)
    }
    const floor = picTop + picH * (1.02 - 0.17 * layer)
    ctx.beginPath()
    ctx.moveTo(left, picTop + picH)
    for (let i = -span; i <= span; i++) {
      const z = line[clamp(middle + i, 0, line.length - 1)]
      ctx.lineTo(left + ((i + span) / (span * 2)) * width, floor - ((z - low) / (high - low || 1)) * picH * 0.42)
    }
    ctx.lineTo(left + width, picTop + picH)
    ctx.closePath()
    ctx.fillStyle = tones[3 - layer]
    ctx.fill()
  }
  ctx.restore()
  ctx.fillStyle = '#22292c'
  ctx.font = `500 ${8 * u}px ${art.serif}`
  ctx.fillText(art.titles[index] ?? '', left + 5 * u, top + 52.5 * u)
  for (let i = 0; i < 2; i++) ctx.fillRect(left + 56 * u, top + (50.5 + i * 4) * u, (i ? 26 : 39) * u, Math.max(0.6, 0.35 * u))
  ctx.restore()
  ctx.strokeStyle = 'rgba(34,41,44,.9)'
  ctx.lineWidth = 1
  ctx.strokeRect(left, top, width, height * rise)
}

/** Gergeti Trinity Church and its bell tower. `s` is the height of the church in pixels. */
function drawChurch(ctx: CanvasRenderingContext2D, x: number, foot: number, s: number, shown: number) {
  if (shown <= 0) return
  ctx.save()
  ctx.globalAlpha = shown
  ctx.translate(x, foot)
  ctx.scale(s, -s)
  const shape = (points: number[][], fill: string) => {
    ctx.beginPath()
    points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)))
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()
  }
  const [dark, mid, lit] = ['#1b2123', '#e9e3d6', '#c9b9a4']
  // Hill it stands on.
  shape([[-1.5, -0.4], [-1.1, 0.0], [-0.6, 0.06], [0.7, 0.05], [1.2, -0.02], [1.8, -0.4]], dark)
  // Bell tower.
  shape([[-0.72, 0.02], [-0.72, 0.4], [-0.44, 0.4], [-0.44, 0.02]], lit)
  shape([[-0.76, 0.39], [-0.58, 0.62], [-0.4, 0.39]], dark)
  shape([[-0.62, 0.22], [-0.62, 0.34], [-0.54, 0.34], [-0.54, 0.22]], dark)
  // Church: nave, side aisles, drum, cone.
  shape([[-0.3, 0.02], [-0.3, 0.34], [-0.02, 0.5], [0.26, 0.34], [0.26, 0.02]], mid)
  shape([[0.26, 0.02], [0.26, 0.34], [0.62, 0.34], [0.62, 0.02]], lit)
  shape([[-0.33, 0.33], [-0.02, 0.51], [0.34, 0.51], [0.65, 0.33], [0.26, 0.33], [-0.02, 0.47], [-0.3, 0.32]], dark)
  shape([[-0.05, 0.48], [-0.05, 0.8], [0.31, 0.8], [0.31, 0.48]], mid)
  shape([[0.13, 0.48], [0.13, 0.8], [0.31, 0.8], [0.31, 0.48]], lit)
  shape([[-0.1, 0.79], [0.13, 1.18], [0.36, 0.79]], dark)
  shape([[-0.06, 0.1], [-0.06, 0.26], [0.02, 0.26], [0.02, 0.1]], dark)
  for (const wx of [0.0, 0.1, 0.2]) shape([[wx, 0.58], [wx, 0.72], [wx + 0.035, 0.72], [wx + 0.035, 0.58]], dark)
  ctx.restore()
}

export const summit = peak
