/**
 * The travel map from Tbilisi to Gergeti, in three steps:
 *
 *   node scripts/build-map.mjs data      heights, land cover, water, road and houses into assets-src/map/,
 *                                        public/map/heights.webp, public/map/towns.dat and src/content/map.json
 *   blender --background --factory-startup --python scripts/blender/map.py -- assets-src/map public/map
 *   node scripts/build-map.mjs pack      turns the renders into the pictures in public/map/
 *   blender --background --factory-startup --python scripts/blender/cards.py -- assets-src/map assets-src/cards
 *   node scripts/build-map.mjs cards     the postcards of the places, into public/map/card-*.webp
 *
 * Sources (cached in assets-src, which git ignores):
 *   heights      Terrain Tiles on AWS Open Data (SRTM and others)
 *   land cover   ESA WorldCover 10 m 2021, CC BY 4.0
 *   colour of the ground   Copernicus Sentinel-2, summers of 2023 and 2024, see scripts/sentinel.mjs
 *   water, road, houses   (c) OpenStreetMap contributors, ODbL, through Overpass and OSRM
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { satellite } from './sentinel.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = path.join(ROOT, 'assets-src/geo')
const WORK = path.join(ROOT, 'assets-src/map')
const OUT = path.join(ROOT, 'public/map')
const AGENT = { 'User-Agent': 'map-build/1.0' }

/* ------------------------------------------------------------------ the frame of the map */

/** Kilometres east and north of this point. */
const ORIGIN = { lon: 44.65, lat: 41.62 }
const KM_LAT = 111.13
const KM_LON = 111.32 * Math.cos((42.2 * Math.PI) / 180)
const toKm = (lon, lat) => [(lon - ORIGIN.lon) * KM_LON, (lat - ORIGIN.lat) * KM_LAT]
const fromKm = (x, y) => [ORIGIN.lon + x / KM_LON, ORIGIN.lat + y / KM_LAT]
/** Mountains stand this much higher than they are, or the map would look flat. */
const EXAG = 1.7

/** Three pictures: the road in two sharp halves, and everything around it, coarser. Lengths in km. */
const SHEETS = [
  { name: 'south', x0: -28, x1: 28, y0: -7, y1: 60, pixel: 0.02, step: 0.05, margin: 4, level: 1 },
  { name: 'north', x0: -28, x1: 28, y0: 58, y1: 125, pixel: 0.02, step: 0.05, margin: 4, level: 1 },
  { name: 'outer', x0: -54, x1: 62, y0: -19, y1: 159, pixel: 0.08, step: 0.2, margin: 0, level: 3 },
]

/** The mesh in the browser: fine along the road, coarse far from it. */
const axis = (...parts) => {
  const out = [parts[0][0]]
  for (const [from, to, step] of parts) {
    const n = Math.round((to - from) / step)
    for (let i = 1; i <= n; i++) out.push(+(from + ((to - from) * i) / n).toFixed(3))
  }
  return out
}
const XS = axis([-54, -28, 0.8], [-28, 28, 0.2], [28, 62, 0.8])
const YS = axis([-19, -7, 0.8], [-7, 125, 0.2], [125, 159, 0.85])

/* ------------------------------------------------------------------ fetching */

async function cached(file, load) {
  if (existsSync(file)) return readFile(file)
  const data = await load()
  await writeFile(file, data)
  return data
}
async function get(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...AGENT, ...init.headers }, signal: AbortSignal.timeout(120000) })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return Buffer.from(await res.arrayBuffer())
}
async function overpass(name, query) {
  return JSON.parse(
    (
      await cached(path.join(CACHE, name), async () => {
        let last
        for (const host of ['overpass-api.de', 'overpass.private.coffee', 'overpass.kumi.systems']) {
          try {
            const data = await get(`https://${host}/api/interpreter`, { method: 'POST', body: new URLSearchParams({ data: query }) })
            if (JSON.parse(data.toString()).elements.length) return data
            last = new Error(`${host}: empty answer`)
          } catch (error) {
            last = error
          }
        }
        throw last
      })
    ).toString(),
  )
}

/* ------------------------------------------------------------------ heights */

const tileX = (lon, z) => ((lon + 180) / 360) * 2 ** z
const tileY = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z

async function terrain(z, west, south, east, north) {
  const N = 256
  const [x0, x1] = [Math.floor(tileX(west, z)), Math.floor(tileX(east, z))]
  const [y0, y1] = [Math.floor(tileY(north, z)), Math.floor(tileY(south, z))]
  const width = (x1 - x0 + 1) * N
  const height = (y1 - y0 + 1) * N
  const grid = new Float32Array(width * height)
  const jobs = []
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push({ x, y })
  for (let k = 0; k < jobs.length; k += 12) {
    await Promise.all(
      jobs.slice(k, k + 12).map(async ({ x, y }) => {
        const png = await cached(path.join(CACHE, `t-${z}-${x}-${y}.png`), () => get(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`))
        const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
        for (let j = 0; j < N; j++)
          for (let i = 0; i < N; i++) {
            const p = (j * N + i) * info.channels
            grid[((y - y0) * N + j) * width + (x - x0) * N + i] = data[p] * 256 + data[p + 1] + data[p + 2] / 256 - 32768
          }
      }),
    )
  }
  console.log(`heights z${z}: ${jobs.length} tiles`)
  return (lon, lat) => {
    const px = Math.min(width - 1.001, Math.max(0, (tileX(lon, z) - x0) * N - 0.5))
    const py = Math.min(height - 1.001, Math.max(0, (tileY(lat, z) - y0) * N - 0.5))
    const i = px | 0
    const j = py | 0
    const u = px - i
    const v = py - j
    const k = j * width + i
    return (grid[k] * (1 - u) + grid[k + 1] * u) * (1 - v) + (grid[k + width] * (1 - u) + grid[k + width + 1] * u) * v
  }
}

/* ------------------------------------------------------------------ land cover */

async function landCover(sheet, width, height) {
  const { fromUrl } = await import('geotiff')
  const file = path.join(WORK, `cover-${sheet.name}.u8`)
  if (existsSync(file)) return new Uint8Array(await readFile(file))
  const out = new Uint8Array(width * height)
  const [west, south] = fromKm(sheet.x0, sheet.y0)
  const [east, north] = fromKm(sheet.x1, sheet.y1)
  for (let tileLat = Math.floor(south / 3) * 3; tileLat < north; tileLat += 3) {
    for (let tileLon = Math.floor(west / 3) * 3; tileLon < east; tileLon += 3) {
      const name = `ESA_WorldCover_10m_2021_v200_N${String(tileLat).padStart(2, '0')}E${String(tileLon).padStart(3, '0')}_Map.tif`
      const tiff = await fromUrl(`https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/${name}`)
      const image = await tiff.getImage(sheet.level)
      const n = image.getWidth()
      const per = n / 3
      const left = Math.max(0, Math.floor((west - tileLon) * per))
      const right = Math.min(n, Math.ceil((east - tileLon) * per))
      const top = Math.max(0, Math.floor((tileLat + 3 - north) * per))
      const bottom = Math.min(n, Math.ceil((tileLat + 3 - south) * per))
      if (right <= left || bottom <= top) continue
      const [data] = await image.readRasters({ window: [left, top, right, bottom] })
      const w = right - left
      for (let j = 0; j < height; j++) {
        const lat = north - ((j + 0.5) / height) * (north - south)
        const row = Math.floor((tileLat + 3 - lat) * per) - top
        if (row < 0 || row >= bottom - top) continue
        for (let i = 0; i < width; i++) {
          const lon = west + ((i + 0.5) / width) * (east - west)
          const col = Math.floor((lon - tileLon) * per) - left
          if (col >= 0 && col < w) out[j * width + i] = data[row * w + col]
        }
      }
      console.log(`land cover ${sheet.name}: ${name}`)
    }
  }
  await writeFile(file, out)
  return out
}

/* ------------------------------------------------------------------ noise */

const hash = (x, y) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const fade = (t) => t * t * (3 - 2 * t)
const noise = (x, y) => {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const u = fade(x - i)
  const v = fade(y - j)
  const a = hash(i, j)
  const b = hash(i + 1, j)
  const c = hash(i, j + 1)
  const d = hash(i + 1, j + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 17, y * 2.1 + 5) * 0.3 + noise(x * 4.3 + 3, y * 4.3 + 29) * 0.15

/* ------------------------------------------------------------------ colour of the ground */

const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const blend = (c, to, k) => {
  c[0] += (to[0] - c[0]) * k
  c[1] += (to[1] - c[1]) * k
  c[2] += (to[2] - c[2]) * k
}
/** Cover classes of WorldCover. */
const TREE = 10
const SHRUB = 20
const GRASS = 30
const BUILT = 50
const WATER = 80

/** The three sheets share one frame for the satellite's pictures, so that they agree in colour. */
const WHOLE = SHEETS.find((sheet) => sheet.name === 'outer')
const FRAME = [...fromKm(WHOLE.x0, WHOLE.y0), ...fromKm(WHOLE.x1, WHOLE.y1)]

const fromSpace = (sheet) =>
  satellite({
    cache: path.join(ROOT, 'assets-src/sentinel'),
    name: sheet.name,
    width: Math.round((sheet.x1 - sheet.x0) / sheet.pixel),
    height: Math.round((sheet.y1 - sheet.y0) / sheet.pixel),
    metres: sheet.pixel * 1000,
    frame: FRAME,
    lonLat: (i, j) => fromKm(sheet.x0 + (i + 0.5) * sheet.pixel, sheet.y1 - (j + 0.5) * sheet.pixel),
  })

/** Seen from space the ground is dim and a little grey: lifted and warmed for a map in a low sun. */
function toned(out, from, k) {
  for (let c = 0; c < 3; c++) out[c] = 255 * Math.min(1, (from[k * 3 + c] / 255) ** 0.8 * 1.1)
  const grey = out[0] * 0.3 + out[1] * 0.59 + out[2] * 0.11
  for (let c = 0; c < 3; c++) out[c] = grey + (out[c] - grey) * 1.12
}

/* ------------------------------------------------------------------ water */

/** Rings and lines of the water, drawn as white on black at the size of the sheet. */
async function waterMask(sheet, width, height, water) {
  const scale = width / (sheet.x1 - sheet.x0)
  const point = ({ lon, lat }) => {
    const [x, y] = toKm(lon, lat)
    return `${((x - sheet.x0) * scale).toFixed(1)},${((sheet.y1 - y) * scale).toFixed(1)}`
  }
  const inside = (pts) => pts.some(({ lon, lat }) => {
    const [x, y] = toKm(lon, lat)
    return x > sheet.x0 - 2 && x < sheet.x1 + 2 && y > sheet.y0 - 2 && y < sheet.y1 + 2
  })
  const shapes = []
  for (const e of water.elements) {
    if (e.type === 'way' && e.geometry && inside(e.geometry)) {
      if (e.tags?.waterway === 'river') {
        const big = /Aragvi|არაგვი|Kura|Mtkvari|მტკვარი|თერგი|Terek|Tergi|Iori|იორი/.test(`${e.tags.name ?? ''} ${e.tags['name:en'] ?? ''}`)
        const w = Math.max(1.2, (big ? 0.07 : 0.028) * scale)
        shapes.push(`<polyline points="${e.geometry.map(point).join(' ')}" fill="none" stroke="#fff" stroke-width="${w.toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>`)
      } else shapes.push(`<polygon points="${e.geometry.map(point).join(' ')}" fill="#fff"/>`)
    }
    if (e.type === 'relation') {
      // The outer ways of a lake, joined end to end into rings.
      const parts = (e.members ?? []).filter((m) => m.role !== 'inner' && m.geometry).map((m) => [...m.geometry])
      const same = (a, b) => a.lat === b.lat && a.lon === b.lon
      while (parts.length) {
        const ring = parts.shift()
        for (let grown = true; grown && !same(ring[0], ring[ring.length - 1]); ) {
          grown = false
          for (let i = 0; i < parts.length; i++) {
            const p = parts[i]
            if (same(ring[ring.length - 1], p[0])) ring.push(...p.slice(1))
            else if (same(ring[ring.length - 1], p[p.length - 1])) ring.push(...p.reverse().slice(1))
            else continue
            parts.splice(i, 1)
            grown = true
            break
          }
        }
        if (inside(ring)) shapes.push(`<polygon points="${ring.map(point).join(' ')}" fill="#fff"/>`)
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#000"/>${shapes.join('')}</svg>`
  return sharp(Buffer.from(svg), { limitInputPixels: false, unlimited: true }).greyscale().raw().toBuffer()
}

/* ------------------------------------------------------------------ the sheets */

async function paint(sheet, heightAt, water, colors) {
  const width = Math.round((sheet.x1 - sheet.x0) / sheet.pixel)
  const height = Math.round((sheet.y1 - sheet.y0) / sheet.pixel)
  const [cover, wet] = await Promise.all([landCover(sheet, width, height), waterMask(sheet, width, height, water)])
  const metres = new Float32Array(width * height)
  for (let j = 0; j < height; j++) {
    const y = sheet.y1 - (j + 0.5) * sheet.pixel
    for (let i = 0; i < width; i++) metres[j * width + i] = heightAt(sheet.x0 + (i + 0.5) * sheet.pixel, y)
  }
  const rgb = Buffer.alloc(width * height * 3)
  const mask = Buffer.alloc(width * height * 3)
  const c = [0, 0, 0]
  for (let j = 0; j < height; j++) {
    const y = sheet.y1 - (j + 0.5) * sheet.pixel
    for (let i = 0; i < width; i++) {
      const k = j * width + i
      const x = sheet.x0 + (i + 0.5) * sheet.pixel
      // The borders of the cover classes wander a little, so they do not look like squares.
      const si = Math.min(width - 1, Math.max(0, Math.round(i + (noise(x * 17, y * 17) - 0.5) * 3)))
      const sj = Math.min(height - 1, Math.max(0, Math.round(j + (noise(x * 17 + 31, y * 17) - 0.5) * 3)))
      const cls = cover[sj * width + si] || GRASS
      const open = wet[k] / 255
      toned(c, colors, k)
      // A little grain below the size of the satellite's pixels.
      const grain = 1 + (noise(x * 40, y * 40) - 0.5) * 0.12
      for (let n = 0; n < 3; n++) c[n] *= grain
      // Rivers thinner than a pixel are lost from space: they are drawn in again, half over what it saw.
      if (open > 0 && metres[k] < 3200) {
        const reservoir = x > -2 && x < 12 && y > 52 && y < 66
        blend(c, reservoir ? [58, 142, 142] : [66, 118, 122], open * 0.55)
      }
      rgb[k * 3] = Math.max(0, Math.min(255, c[0]))
      rgb[k * 3 + 1] = Math.max(0, Math.min(255, c[1]))
      rgb[k * 3 + 2] = Math.max(0, Math.min(255, c[2]))
      mask[k * 3] = cls === TREE ? 255 : cls === SHRUB ? 120 : 0
      mask[k * 3 + 1] = Math.max(wet[k], cls === WATER ? 255 : 0)
      mask[k * 3 + 2] = cls === BUILT ? 255 : 0
    }
  }
  const raw = { raw: { width, height, channels: 3 }, limitInputPixels: false }
  await sharp(rgb, raw).png({ compressionLevel: 6 }).toFile(path.join(WORK, `albedo-${sheet.name}.png`))
  await sharp(mask, raw).png({ compressionLevel: 6 }).toFile(path.join(WORK, `mask-${sheet.name}.png`))
  console.log(`painted ${sheet.name} ${width}x${height}`)
  return { width, height }
}

/** Heights for the mesh that Blender renders, row by row from the south. */
async function relief(sheet, heightAt) {
  const [x0, x1, y0, y1] = [sheet.x0 - sheet.margin, sheet.x1 + sheet.margin, sheet.y0 - sheet.margin, sheet.y1 + sheet.margin]
  const nx = Math.round((x1 - x0) / sheet.step) + 1
  const ny = Math.round((y1 - y0) / sheet.step) + 1
  const grid = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) grid[j * nx + i] = heightAt(x0 + ((x1 - x0) * i) / (nx - 1), y0 + ((y1 - y0) * j) / (ny - 1))
  await writeFile(path.join(WORK, `relief-${sheet.name}.f32`), Buffer.from(grid.buffer))
  return { x0, x1, y0, y1, nx, ny }
}

/* ------------------------------------------------------------------ the road, the places, the houses */

const PLACES = [
  { name: 'Tbilisi', lon: 44.8015, lat: 41.6934, metres: 426 },
  { name: 'Mtskheta', lon: 44.7188, lat: 41.8451, metres: 476 },
  { name: 'Ananuri', lon: 44.7032, lat: 42.1636, metres: 827 },
  { name: 'Gudauri', lon: 44.4793, lat: 42.4772, metres: 2231 },
  { name: 'Stepantsminda', lon: 44.6429, lat: 42.6569, metres: 1768 },
  { name: 'Gergeti', lon: 44.6203, lat: 42.6625, metres: 2129 },
]
/** Where the landmarks of the map stand, besides the places. */
const SITES = {
  tvTower: [44.7869, 41.6949],
  narikala: [44.8089, 41.6878],
  sameba: [44.8166, 41.6975],
  svetitskhoveli: [44.7207, 41.8419],
  jvari: [44.7336, 41.8383],
  ananuri: [44.7029, 42.1641],
  gergeti: [44.6203, 42.6625],
  kazbek: [44.5181, 42.6969],
  lift: [44.4746, 42.4832],
}
const TOWNS = [
  { name: 'tbilisi', box: [41.678, 44.778, 41.724, 44.84], most: 5200 },
  { name: 'mtskheta', box: [41.834, 44.7, 41.857, 44.735], most: 900 },
  { name: 'ananuri', box: [42.152, 44.69, 42.172, 44.715], most: 200 },
  { name: 'gudauri', box: [42.462, 44.462, 42.496, 44.502], most: 400 },
  { name: 'stepantsminda', box: [42.642, 44.615, 42.676, 44.665], most: 900 },
]

/** The road, a point every 120 m, each on the ground of the mesh. */
async function road(heightAt) {
  const route = JSON.parse((await readFile(path.join(CACHE, 'route.json'))).toString()).routes[0].geometry.coordinates.map(([lon, lat]) => toKm(lon, lat))
  const points = []
  let carry = 0
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1], route[i]]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1])
    for (let s = carry; s < long; s += 0.12) points.push([a[0] + ((b[0] - a[0]) * s) / long, a[1] + ((b[1] - a[1]) * s) / long])
    carry = (((carry - long) % 0.12) + 0.12) % 0.12
  }
  points.push(route[route.length - 1])
  return points.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3), heightAt(x, y)])
}

/**
 * Woods that stand up round the places and beside the road, where the land cover has trees. Each is [x, y, z, height].
 * They are shuffled, so that a phone can draw every other one and still have them everywhere.
 */
async function woods(meshHeight, route) {
  const places = PLACES.filter((p) => p.name !== 'Tbilisi').map((p) => toKm(p.lon, p.lat))
  const sites = Object.values(SITES).map(([lon, lat]) => toKm(lon, lat))
  const cell = (x, y) => `${Math.floor(x / 0.5)},${Math.floor(y / 0.5)}`
  // The road as dense points, sorted into squares of half a kilometre.
  const road = new Map()
  for (let i = 1; i < route.length; i++) {
    const [ax, ay] = route[i - 1]
    const [bx, by] = route[i]
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.03)
    for (let k = 0; k < steps; k++) {
      const p = [ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps]
      const key = cell(p[0], p[1])
      if (!road.has(key)) road.set(key, [])
      road.get(key).push(p)
    }
  }
  const toRoad = (x, y) => {
    let near = 9
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) for (const [px, py] of road.get(cell(x + dx * 0.5, y + dy * 0.5)) ?? []) near = Math.min(near, Math.hypot(px - x, py - y))
    return near
  }
  const out = []
  const STEP = 0.045
  for (const sheet of SHEETS.filter((s) => s.name !== 'outer')) {
    const width = Math.round((sheet.x1 - sheet.x0) / sheet.pixel)
    const height = Math.round((sheet.y1 - sheet.y0) / sheet.pixel)
    const cover = await landCover(sheet, width, height)
    // The two sheets overlap: each takes its side of the 59th kilometre.
    const [from, to] = sheet.name === 'south' ? [sheet.y0, 59] : [59, sheet.y1]
    for (let j = 0; from + j * STEP < to; j++)
      for (let i = 0; sheet.x0 + i * STEP < sheet.x1; i++) {
        const x = sheet.x0 + (i + hash(i, j)) * STEP
        const y = from + (j + hash(i + 91, j + 7)) * STEP
        const at = Math.floor((sheet.y1 - y) / sheet.pixel) * width + Math.floor((x - sheet.x0) / sheet.pixel)
        if (cover[at] !== TREE) continue
        // Thick round the places, thinner along the road.
        const chance = hash(i * 7, j * 13)
        const stays = places.some(([px, py]) => Math.hypot(x - px, y - py) < 2.5) ? chance < 0.75 : chance < 0.4 && toRoad(x, y) < 0.45
        if (!stays || toRoad(x, y) < 0.035 || sites.some(([px, py]) => Math.hypot(x - px, y - py) < 0.45)) continue
        out.push([x, y, meshHeight(x, y) - 0.003, 0.019 + hash(i + 5, j + 3) * 0.014])
      }
  }
  const order = (tree) => hash(Math.round(tree[0] * 1000), Math.round(tree[1] * 1000))
  out.sort((a, b) => order(a) - order(b))
  console.log(`woods: ${out.length} trees`)
  return out
}

async function houses(meshHeight) {
  const list = []
  for (const town of TOWNS) {
    const [s, w, n, e] = town.box
    const json = await overpass(`houses-${town.name}.json`, `[out:json][timeout:90];way["building"](${s},${w},${n},${e});out geom tags;`)
    const found = []
    for (const way of json.elements) {
      if (!way.geometry || way.geometry.length < 4) continue
      const pts = way.geometry.map((g) => toKm(g.lon, g.lat))
      // The box along its longest wall.
      let angle = 0
      let longest = 0
      for (let i = 1; i < pts.length; i++) {
        const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
        if (l > longest) [longest, angle] = [l, Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0])]
      }
      const [c, sn] = [Math.cos(angle), Math.sin(angle)]
      const turned = pts.map(([x, y]) => [x * c + y * sn, -x * sn + y * c])
      const xs = turned.map((p) => p[0])
      const ys = turned.map((p) => p[1])
      const [a, b, d, f] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      const [u, v] = [(a + b) / 2, (d + f) / 2]
      const [x, y] = [u * c - v * sn, u * sn + v * c]
      const levels = Number(way.tags?.['building:levels']) || 2 + Math.floor(hash(way.id % 100000, 3) * 3)
      const kind = hash(way.id % 100000, 7)
      found.push({ x, y, w: b - a, d: f - d, angle, levels, kind, area: (b - a) * (f - d) })
    }
    found.sort((a, b) => b.area - a.area)
    for (const h of found.slice(0, town.most)) {
      // Larger than life, so they can be seen at all from this height, and as wide for their height as houses are.
      const levels = Math.min(24, h.levels)
      // Blocks of flats have flat roofs, which the number says with a 10 in front; houses have gables.
      const flat = levels > 5
      const side = (km) => Math.min(0.12, Math.max(0.022, km * 2.4))
      const color = h.kind < 0.42 ? 0 : h.kind < 0.56 ? 1 : h.kind < 0.82 ? 2 : h.kind < 0.93 ? 3 : 4
      list.push([h.x, h.y, meshHeight(h.x, h.y), side(h.w), side(h.d), levels * 0.0068 * (flat ? 1 : 1.45), h.angle, flat ? color + 10 : color])
    }
    console.log(`${town.name}: ${Math.min(found.length, town.most)} of ${found.length} houses`)
  }
  return list
}

/* ------------------------------------------------------------------ steps */

async function data() {
  await Promise.all([CACHE, WORK, OUT].map((dir) => mkdir(dir, { recursive: true })))
  const fine = await terrain(12, 44.25, 41.5, 45.05, 42.8)
  const coarse = await terrain(10, 43.9, 41.38, 45.5, 43.12)
  /** Metres above the sea, anywhere on the map, as the land is. */
  const landAt = (x, y) => {
    const [lon, lat] = fromKm(x, y)
    const near = smooth(0, 3, Math.min(x + 30, 30 - x, y + 11, 129 - y))
    const far = near < 1 ? coarse(lon, lat) : 0
    return near > 0 ? far + (fine(lon, lat) - far) * near : far
  }
  // The church of Gergeti stands on a hilltop that a mesh every 200 m rounds away, and the landmark is drawn far
  // larger than life: its crown is levelled wide enough to carry it.
  const [crownX, crownY] = toKm(...SITES.gergeti)
  const crown = landAt(crownX, crownY)
  const heightAt = (x, y) => {
    const land = landAt(x, y)
    const far = Math.hypot(x - crownX, y - crownY)
    if (far > 1.5) return land
    return land + (crown - land) * (1 - smooth(0.6, 1.5, far * (1 + (fbm(x * 3, y * 3) - 0.5) * 0.4)))
  }

  // The mesh of the browser, and heights on it the way its triangles have them.
  const metres = new Float32Array(XS.length * YS.length)
  const pixels = Buffer.alloc(XS.length * YS.length * 3)
  for (let j = 0; j < YS.length; j++)
    for (let i = 0; i < XS.length; i++) {
      const m = Math.max(0, Math.round(heightAt(XS[i], YS[j])))
      metres[j * XS.length + i] = m
      pixels[(j * XS.length + i) * 3] = m >> 8
      pixels[(j * XS.length + i) * 3 + 1] = m & 255
    }
  await sharp(pixels, { raw: { width: XS.length, height: YS.length, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'heights.webp'))
  const find = (list, v) => {
    let [lo, hi] = [0, list.length - 2]
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (list[mid] <= v) lo = mid
      else hi = mid - 1
    }
    return [lo, Math.min(1, Math.max(0, (v - list[lo]) / (list[lo + 1] - list[lo])))]
  }
  /** Height of the mesh, in the units of the map (km, exaggerated). */
  const meshHeight = (x, y) => {
    const [i, u] = find(XS, x)
    const [j, v] = find(YS, y)
    const at = (a, b) => metres[b * XS.length + a]
    const h = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
    return +((h / 1000) * EXAG).toFixed(4)
  }

  const water = await overpass(
    'water.json',
    '[out:json][timeout:120];(way["natural"="water"](41.4,43.9,43.1,45.5);relation["natural"="water"](41.4,43.9,43.1,45.5);way["waterway"="river"](41.4,43.9,43.1,45.5););out geom;',
  )
  const info = { exag: EXAG, sheets: {} }
  // The colour from space first for the sheet that covers the most.
  const colors = {}
  for (const sheet of [...SHEETS].sort((a, b) => b.pixel - a.pixel)) colors[sheet.name] = await fromSpace(sheet)
  for (const sheet of SHEETS) {
    const [picture, mesh] = await Promise.all([paint(sheet, heightAt, water, colors[sheet.name]), relief(sheet, heightAt)])
    info.sheets[sheet.name] = { x0: sheet.x0, x1: sheet.x1, y0: sheet.y0, y1: sheet.y1, ...picture, mesh }
  }

  const places = PLACES.map((p) => {
    const [x, y] = toKm(p.lon, p.lat)
    return { name: p.name, metres: p.metres, x: +x.toFixed(3), y: +y.toFixed(3), z: meshHeight(x, y) }
  })
  const sites = Object.fromEntries(
    Object.entries(SITES).map(([name, [lon, lat]]) => {
      const [x, y] = toKm(lon, lat)
      return [name, [+x.toFixed(3), +y.toFixed(3), meshHeight(x, y)]]
    }),
  )
  const towns = await houses(meshHeight)
  await writeFile(path.join(OUT, 'towns.dat'), Buffer.from(Float32Array.from(towns.flat()).buffer))
  const route = await road(meshHeight)
  await writeFile(path.join(OUT, 'trees.dat'), Buffer.from(Float32Array.from((await woods(meshHeight, route)).flat()).buffer))
  const bounds = Object.fromEntries(Object.entries(info.sheets).map(([name, s]) => [name, [s.x0, s.y0, s.x1, s.y1]]))
  await writeFile(path.join(ROOT, 'src/content/map.json'), JSON.stringify({ exag: EXAG, xs: XS, ys: YS, sheets: bounds, places, sites, route }) + '\n')
  await writeFile(path.join(WORK, 'info.json'), JSON.stringify({ ...info, places, sites, towns, route }) + '\n')
  console.log(`mesh ${XS.length}x${YS.length}, road ${route.length} points, ${towns.length} houses`)
}

/** The lit ground, with the places right under the landmarks taken from the picture that has none. */
async function underfoot(name) {
  const load = (suffix) => sharp(path.join(WORK, `render-${name}${suffix}.png`), { limitInputPixels: false }).raw().toBuffer({ resolveWithObject: true })
  const [lit, clean, foot] = await Promise.all([load(''), load('-clean'), load('-foot')])
  const { width, height } = lit.info
  const under = (i, j) => i >= 0 && j >= 0 && i < width && j < height && foot.data[(j * width + i) * 4 + 3] > 20
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      if (!(under(i, j) || under(i - 2, j) || under(i + 2, j) || under(i, j - 2) || under(i, j + 2))) continue
      const k = (j * width + i) * 3
      clean.data.copy(lit.data, k, k, k + 3)
    }
  return lit
}

async function pack() {
  await mkdir(OUT, { recursive: true })
  const report = []
  for (const { name } of SHEETS) {
    const { data, info } = await underfoot(name)
    const raw = { raw: { width: info.width, height: info.height, channels: 3 }, limitInputPixels: false }
    const { width } = info
    const sizes = name === 'outer' ? [['', 1024], ['-small', 640]] : [['', 2048], ['-small', 1024]]
    for (const [suffix, size] of sizes) {
      const out = await sharp(data, raw)
        .resize(Math.min(width, size))
        // The satellite's detail is soft: a little sharpening brings out fields, gullies and roofs.
        .sharpen({ sigma: 0.5, m1: 0.3, m2: 1.2 })
        .webp({ quality: suffix ? 76 : 80, smartSubsample: true, effort: 6 })
        .toFile(path.join(OUT, `${name}${suffix}.webp`))
      report.push(`${name}${suffix} ${out.width}x${out.height} ${Math.round(out.size / 1024)} KB`)
    }
  }
  console.log(report.join(', '))
}

/** The postcards are shown about 300 px wide: twice that for sharp screens, and a little to spare. */
async function cards() {
  const from = path.join(ROOT, 'assets-src/cards')
  for (const file of (await readdir(from)).filter((name) => name.endsWith('.png'))) {
    const name = `card-${path.basename(file, '.png')}.webp`
    const { size } = await sharp(path.join(from, file)).resize(720).webp({ quality: 80, smartSubsample: true, effort: 6 }).toFile(path.join(OUT, name))
    console.log(name, Math.round(size / 1024), 'KB')
  }
}

const step = process.argv[2]
if (step === 'data') await data()
else if (step === 'pack') await pack()
else if (step === 'cards') await cards()
else console.log('Usage: node scripts/build-map.mjs data | pack | cards')
