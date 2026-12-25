/**
 * The colour of the ground as the Sentinel-2 satellites saw it, for the maps.
 *
 * The pictures are Level-2A "true colour" scenes of the Copernicus programme, which the public bucket of
 * Element 84 on AWS serves as cloud optimised GeoTIFFs: only the part that is needed is read, at the size it is
 * needed. Of several summer days each pixel takes the middle one by brightness, after the clouds that every scene's
 * own classification marks are left out. So clouds and shadows that the classification misses drop out as well, and
 * no seams show between the scenes.
 *
 * Use of the data is free and open, with the credit "Contains modified Copernicus Sentinel data <year>".
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

const SEARCH = 'https://earth-search.aws.element84.com/v1/search'
const AGENT = { 'User-Agent': 'map-build/1.0' }
/** Summers, when most of the ground is bare of snow and the sun is high. */
const SUMMERS = ['2023-06-20T00:00:00Z/2023-09-15T23:59:59Z', '2024-06-20T00:00:00Z/2024-09-15T23:59:59Z']
/** So many days are looked at for every tile. */
const DAYS = 5
/** Classes of the scene classification that are no ground: nothing, broken pixel, shadow of a cloud, clouds. */
const UNCLEAR = new Set([0, 1, 3, 8, 9, 10])

/* ------------------------------------------------------------------ UTM */

const A = 6378137
const F = 1 / 298.257223563
const N = F / (2 - F)
const RADIUS = (A / (1 + N)) * (1 + (N * N) / 4 + N ** 4 / 64)
const ALPHA = [N / 2 - (2 * N * N) / 3 + (5 * N ** 3) / 16, (13 * N * N) / 48 - (3 * N ** 3) / 5, (61 * N ** 3) / 240]
const ROOT_N = (2 * Math.sqrt(N)) / (1 + N)

/** Metres east and north in a northern UTM zone, as the tiles are laid out. */
function utm(lon, lat, zone) {
  const phi = (lat * Math.PI) / 180
  const lambda = ((lon - (zone * 6 - 183)) * Math.PI) / 180
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - ROOT_N * Math.atanh(ROOT_N * Math.sin(phi)))
  const xi = Math.atan2(t, Math.cos(lambda))
  const eta = Math.atanh(Math.sin(lambda) / Math.sqrt(1 + t * t))
  let east = eta
  let north = xi
  for (let j = 1; j <= 3; j++) {
    east += ALPHA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta)
    north += ALPHA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta)
  }
  return [500000 + 0.9996 * RADIUS * east, 0.9996 * RADIUS * north]
}

/* ------------------------------------------------------------------ finding the scenes */

/** All the scenes of a time that are nearly free of cloud, a page at a time. */
async function search(bbox, datetime) {
  let body = { collections: ['sentinel-2-l2a'], bbox, datetime, query: { 'eo:cloud_cover': { lt: 8 } }, limit: 100 }
  const found = []
  while (body) {
    const page = await again(async () => {
      const answer = await fetch(SEARCH, {
        method: 'POST',
        headers: { ...AGENT, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120000),
      })
      if (!answer.ok) throw new Error(`${answer.status} ${SEARCH}`)
      return answer.json()
    }, 7)
    found.push(...page.features)
    const next = page.features.length && page.links?.find((link) => link.rel === 'next')
    body = next?.body ? (next.merge ? { ...body, ...next.body } : next.body) : null
  }
  return found
}

async function scenes(cache, bbox) {
  const file = path.join(cache, `scenes-${bbox.map((v) => v.toFixed(2)).join('_')}.json`)
  if (existsSync(file)) return JSON.parse((await readFile(file)).toString())
  const found = (await Promise.all(SUMMERS.map((summer) => search(bbox, summer)))).flat().map((f) => ({
    id: f.id,
    date: f.properties.datetime.slice(0, 10),
    tile: f.properties['grid:code'],
    zone: Number(String(f.properties['proj:epsg'] ?? f.properties['proj:code']).slice(-2)),
    cloud: f.properties['eo:cloud_cover'],
    empty: f.properties['s2:nodata_pixel_percentage'] ?? 0,
    bbox: f.bbox,
    visual: f.assets.visual.href,
    classes: f.assets.scl.href,
  }))
  // For each tile the few clearest and fullest scenes are enough, the best of all first.
  const byTile = Map.groupBy(found, (s) => s.tile)
  const score = (s) => s.cloud + s.empty * 0.12
  const chosen = [...byTile.values()].flatMap((list) => list.sort((a, b) => score(a) - score(b)).slice(0, DAYS))
  chosen.sort((a, b) => score(a) - score(b) || a.id.localeCompare(b.id))
  await writeFile(file, JSON.stringify(chosen))
  return chosen
}

/* ------------------------------------------------------------------ reading */

/** The part of a scene's picture between two UTM corners, from the overview that fits `metres` per pixel. */
async function cut(href, metres, [west, south, east, north]) {
  const { fromUrl } = await import('geotiff')
  const tiff = await fromUrl(href, { allowFullFile: false })
  const base = await tiff.getImage(0)
  const [x0, y0] = base.getOrigin()
  const fine = base.getResolution()[0]
  let image = base
  let step = fine
  for (let i = 1; i < (await tiff.getImageCount()); i++) {
    const smaller = await tiff.getImage(i)
    const res = (fine * base.getWidth()) / smaller.getWidth()
    if (res > metres * 1.15) break
    image = smaller
    step = res
  }
  const clampX = (v) => Math.min(image.getWidth(), Math.max(0, v))
  const clampY = (v) => Math.min(image.getHeight(), Math.max(0, v))
  const window = [
    clampX(Math.floor((west - x0) / step) - 1),
    clampY(Math.floor((y0 - north) / step) - 1),
    clampX(Math.ceil((east - x0) / step) + 1),
    clampY(Math.ceil((y0 - south) / step) + 1),
  ]
  const data = await image.readRasters({ window, interleave: true })
  return {
    step,
    data,
    width: window[2] - window[0],
    height: window[3] - window[1],
    bands: image.getSamplesPerPixel(),
    at(e, nn) {
      const i = Math.floor((e - x0) / step) - window[0]
      const j = Math.floor((y0 - nn) / step) - window[1]
      return i < 0 || j < 0 || i >= this.width || j >= this.height ? -1 : (j * this.width + i) * this.bands
    },
    tile: [x0, y0 - base.getHeight() * fine, x0 + base.getWidth() * fine, y0],
  }
}

/** A few tries, as the bucket now and then drops a connection. */
async function again(work, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      return await work()
    } catch (error) {
      if (i === tries) throw error
      await new Promise((done) => setTimeout(done, 2000 * i))
    }
  }
}

/* ------------------------------------------------------------------ the mosaic */

/** The lon and lat of the pixels, worked out on a coarse net and read between its knots. */
function net(width, height, lonLat, zone) {
  const every = 32
  const cols = Math.ceil((width - 1) / every) + 1
  const rows = Math.ceil((height - 1) / every) + 1
  const east = new Float64Array(cols * rows)
  const north = new Float64Array(cols * rows)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const [lon, lat] = lonLat(c * every, r * every)
      ;[east[r * cols + c], north[r * cols + c]] = utm(lon, lat, zone)
    }
  return (i, j, out) => {
    const c = Math.min(cols - 2, (i / every) | 0)
    const r = Math.min(rows - 2, (j / every) | 0)
    const u = i / every - c
    const v = j / every - r
    const k = r * cols + c
    out[0] = (east[k] * (1 - u) + east[k + 1] * u) * (1 - v) + (east[k + cols] * (1 - u) + east[k + cols + 1] * u) * v
    out[1] = (north[k] * (1 - u) + north[k + 1] * u) * (1 - v) + (north[k + cols] * (1 - u) + north[k + cols + 1] * u) * v
    return out
  }
}

/** Marks everything within `r` pixels of a marked one: clouds have thin edges that the classification leaves. */
function widen(marked, w, h, r) {
  const along = (from, to, outer, inner, step, skip) => {
    for (let a = 0; a < outer; a++) {
      const start = a * skip
      let last = -Infinity
      for (let b = 0; b < inner; b++) {
        if (from[start + b * step]) last = b
        if (b - last <= r) to[start + b * step] = 1
      }
      last = Infinity
      for (let b = inner - 1; b >= 0; b--) {
        if (from[start + b * step]) last = b
        if (last - b <= r) to[start + b * step] = 1
      }
    }
  }
  const rows = new Uint8Array(w * h)
  along(marked, rows, h, w, 1, w)
  const out = new Uint8Array(w * h)
  along(rows, out, w, h, w, 1)
  return out
}

/**
 * The colour of a grid of pixels, `lonLat(i, j)` being the middle of the pixel in column i and row j, and `metres`
 * the length of a pixel on the ground. Returns RGB, three bytes a pixel, and keeps it in `cache` under `name`.
 * Grids of one map are given the same `frame` [west, south, east, north], so that they take the same scenes and
 * agree in colour where they meet.
 */
export async function satellite({ cache, name, width, height, lonLat, metres, frame }) {
  await mkdir(cache, { recursive: true })
  const file = path.join(cache, `${name}-${width}x${height}.rgb`)
  if (existsSync(file)) return new Uint8Array(await readFile(file))

  const list = await scenes(cache, frame)
  const nets = new Map()
  const size = width * height
  /** Up to DAYS clear colours of every pixel, and one for pixels that no scene saw clearly. */
  const seen = new Uint8Array(size * 3 * DAYS)
  const count = new Uint8Array(size)
  const spare = new Uint8Array(size * 3)
  const spared = new Uint8Array(size)
  const p = [0, 0]

  let lost = 0
  for (const scene of list) {
    if (!nets.has(scene.zone)) nets.set(scene.zone, net(width, height, lonLat, scene.zone))
    const where = nets.get(scene.zone)
    // Which of the pixels that can still use a colour does this scene reach, and how far do they spread?
    const [w, s, e, n] = scene.bbox
    let box = [Infinity, Infinity, -Infinity, -Infinity]
    let range = [width, height, 0, 0]
    for (let j = 0; j < height; j += 4)
      for (let i = 0; i < width; i += 4) {
        if (count[j * width + i] >= DAYS) continue
        const [lon, lat] = lonLat(i, j)
        if (lon < w || lon > e || lat < s || lat > n) continue
        where(i, j, p)
        box = [Math.min(box[0], p[0]), Math.min(box[1], p[1]), Math.max(box[2], p[0]), Math.max(box[3], p[1])]
        range = [Math.min(range[0], i), Math.min(range[1], j), Math.max(range[2], i), Math.max(range[3], j)]
      }
    if (range[0] > range[2]) continue
    const margin = metres * 8
    const window = [box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin]
    let read
    try {
      read = await again(() => Promise.all([cut(scene.visual, metres, window), cut(scene.classes, Math.max(metres, 20), window)]), 7)
    } catch (error) {
      // One scene less hardly shows, as others cover the same ground. Many would.
      if (++lost > 5) throw error
      console.log(`  ${scene.id} could not be read and is left out`)
      continue
    }
    const [picture, classes] = read
    const unclear = Uint8Array.from(classes.data, (v) => (UNCLEAR.has(v) ? 1 : 0))
    const cloudy = widen(unclear, classes.width, classes.height, Math.max(2, Math.round(120 / classes.step)))

    let added = 0
    for (let j = Math.max(0, range[1] - 4); j <= Math.min(height - 1, range[3] + 4); j++)
      for (let i = Math.max(0, range[0] - 4); i <= Math.min(width - 1, range[2] + 4); i++) {
        const at = j * width + i
        if (count[at] >= DAYS) continue
        where(i, j, p)
        const k = picture.at(p[0], p[1])
        if (k < 0 || picture.data[k] + picture.data[k + 1] + picture.data[k + 2] < 6) continue
        if (!spared[at]) {
          for (let c = 0; c < 3; c++) spare[at * 3 + c] = picture.data[k + c]
          spared[at] = 1
        }
        const c = classes.at(p[0], p[1])
        if (c < 0 || cloudy[c]) continue
        const o = (at * DAYS + count[at]) * 3
        for (let b = 0; b < 3; b++) seen[o + b] = picture.data[k + b]
        count[at]++
        added++
      }
    if (added) console.log(`  ${scene.tile.slice(5)} ${scene.date} cloud ${scene.cloud.toFixed(1)}%: ${((added / size) * 100).toFixed(1)}% of ${name}`)
  }

  const out = new Uint8Array(size * 3)
  const done = new Uint8Array(size)
  const order = []
  const luma = (o) => seen[o] * 0.3 + seen[o + 1] * 0.59 + seen[o + 2] * 0.11
  let left = 0
  for (let at = 0; at < size; at++) {
    const n = count[at]
    if (!n) {
      if (spared[at]) for (let c = 0; c < 3; c++) out[at * 3 + c] = spare[at * 3 + c]
      done[at] = spared[at]
      left += 1 - spared[at]
      continue
    }
    order.length = 0
    for (let k = 0; k < n; k++) order.push((at * DAYS + k) * 3)
    order.sort((a, b) => luma(a) - luma(b))
    const [a, b] = [order[(n - 1) >> 1], order[n >> 1]]
    for (let c = 0; c < 3; c++) out[at * 3 + c] = (seen[a + c] + seen[b + c]) >> 1
    done[at] = 1
  }

  // Whatever no scene saw at all takes the colour of its neighbours.
  for (let pass = 0; left && pass < 400; pass++) {
    const before = left
    for (let at = 0; at < size; at++) {
      if (done[at]) continue
      const i = at % width
      for (const k of [i > 0 ? at - 1 : -1, i < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (k < 0 || k >= size || done[k] !== 1) continue
        for (let c = 0; c < 3; c++) out[at * 3 + c] = out[k * 3 + c]
        done[at] = 2
        left--
        break
      }
    }
    for (let at = 0; at < size; at++) if (done[at] === 2) done[at] = 1
    if (before === left) break
  }

  await writeFile(file, out)
  return out
}
