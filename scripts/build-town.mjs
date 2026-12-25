/**
 * The evening over Tbilisi of the About scene, in four steps:
 *
 *   node scripts/build-town.mjs data      heights, houses, streets, river and woods around the old town,
 *                                        into assets-src/town/scene.json
 *   blender --background --factory-startup --python scripts/blender/town.py -- assets-src/town
 *   blender --background --factory-startup --python scripts/blender/walkers.py -- assets-src/town
 *   node scripts/build-town.mjs pack      turns the renders into public/views/dusk-<form>-*.webp, life.webp and
 *                                        life-<form>.json (what moves, and where), and writes
 *                                        src/content/evening.json: where the tower, the hills and the sky are
 *
 * Sources (cached in assets-src, which git ignores):
 *   heights      Terrain Tiles on AWS Open Data (SRTM and others)
 *   woods        ESA WorldCover 10 m 2021, CC BY 4.0
 *   houses, streets, river   (c) OpenStreetMap contributors, ODbL, through Overpass
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = path.join(ROOT, 'assets-src/geo')
const WORK = path.join(ROOT, 'assets-src/town')
const OUT = path.join(ROOT, 'public/views')
const AGENT = { 'User-Agent': 'map-build/1.0' }

/** Metres east and north of the Peace Bridge, and above the river. */
const ORIGIN = { lon: 44.8087, lat: 41.6931 }
const M_LAT = 111100
const M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)
const RIVER = 398
const toM = (lon, lat) => [(lon - ORIGIN.lon) * M_LON, (lat - ORIGIN.lat) * M_LAT]
const fromM = (x, y) => [ORIGIN.lon + x / M_LON, ORIGIN.lat + y / M_LAT]
const round = (v) => Math.round(v * 10) / 10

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

const tileX = (lon, z) => ((lon + 180) / 360) * 2 ** z
const tileY = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z

/** Heights in metres above the sea, from the tiles of one zoom level. */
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

/** WorldCover classes on a grid of `step` metres over a box of the scene, from the south-west row by row. */
async function cover(name, [x0, y0, x1, y1], step, level) {
  const [nx, ny] = [Math.round((x1 - x0) / step), Math.round((y1 - y0) / step)]
  const file = path.join(WORK, `cover-${name}.u8`)
  if (existsSync(file)) return { nx, ny, data: new Uint8Array(await readFile(file)) }
  const { fromUrl } = await import('geotiff')
  const out = new Uint8Array(nx * ny)
  const [west, south] = fromM(x0, y0)
  const [east, north] = fromM(x1, y1)
  const tiff = await fromUrl('https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N39E042_Map.tif')
  const image = await tiff.getImage(level)
  const per = image.getWidth() / 3
  const left = Math.floor((west - 42) * per)
  const right = Math.ceil((east - 42) * per)
  const top = Math.floor((42 - north) * per)
  const bottom = Math.ceil((42 - south) * per)
  const [data] = await image.readRasters({ window: [left, top, right, bottom] })
  const w = right - left
  for (let j = 0; j < ny; j++) {
    const [, lat] = fromM(x0, y0 + (j + 0.5) * step)
    const row = Math.min(bottom - top - 1, Math.max(0, Math.floor((42 - lat) * per) - top))
    for (let i = 0; i < nx; i++) {
      const [lon] = fromM(x0 + (i + 0.5) * step, y0)
      const col = Math.min(w - 1, Math.max(0, Math.floor((lon - 42) * per) - left))
      out[j * nx + i] = data[row * w + col]
    }
  }
  await writeFile(file, out)
  return { nx, ny, data: out }
}

/** A number in 0..1 that is always the same for the same two. */
const hash = (x, y) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const inside = (ring, x, y) => {
  let in_ = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]]
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) in_ = !in_
  }
  return in_
}

/** The outlines of the water, its ways joined end to end. */
function rings(json) {
  const closed = []
  const open = []
  for (const el of json.elements) {
    if (el.type === 'way' && el.geometry) open.push(el.geometry.map((g) => toM(g.lon, g.lat)))
    for (const m of el.members ?? []) if (m.role !== 'inner' && m.geometry) open.push(m.geometry.map((g) => toM(g.lon, g.lat)))
  }
  const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1
  while (open.length) {
    let ring = open.pop()
    let grew = true
    while (grew && !same(ring[0], ring[ring.length - 1])) {
      grew = false
      for (let i = 0; i < open.length; i++) {
        const next = open[i]
        const end = ring[ring.length - 1]
        if (same(end, next[0])) ring = ring.concat(next.slice(1))
        else if (same(end, next[next.length - 1])) ring = ring.concat([...next].reverse().slice(1))
        else continue
        open.splice(i, 1)
        grew = true
        break
      }
    }
    if (ring.length > 3 && same(ring[0], ring[ring.length - 1])) closed.push(ring)
  }
  return closed
}

/* ------------------------------------------------------------------ data */

/** The part that is built in full, in metres. */
const NEAR = [-2700, -1400, 900, 2200]
/** Around it, the land out to the horizon. */
const FAR = [-24000, -12000, 4000, 20000]

async function data() {
  await Promise.all([CACHE, WORK, OUT].map((dir) => mkdir(dir, { recursive: true })))
  const [w, s] = fromM(NEAR[0] - 400, NEAR[1] - 400)
  const [e, n] = fromM(NEAR[2] + 400, NEAR[3] + 400)
  const fine = await terrain(13, w, s, e, n)
  const [fw, fs] = fromM(FAR[0], FAR[1])
  const [fe, fn] = fromM(FAR[2], FAR[3])
  const coarse = await terrain(10, fw, fs, fe, fn)

  // The same download as build-map.mjs makes, under the same name.
  const water = await overpass(
    'water.json',
    '[out:json][timeout:120];(way["natural"="water"](41.4,43.9,43.1,45.5);relation["natural"="water"](41.4,43.9,43.1,45.5);way["waterway"="river"](41.4,43.9,43.1,45.5););out geom;',
  )
  const [mx0, my0, mx1, my1] = NEAR
  const rivers = rings(water).filter((ring) => ring.some(([x, y]) => x > mx0 - 2000 && x < mx1 + 2000 && y > my0 - 2000 && y < my1 + 2000))
  const wet = (x, y) => rivers.some((ring) => inside(ring, x, y))

  const grid = ([x0, y0, x1, y1], step, height) => {
    const [nx, ny] = [Math.round((x1 - x0) / step) + 1, Math.round((y1 - y0) / step) + 1]
    const z = []
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z.push(round(height(x0 + i * step, y0 + j * step)))
    return { x0, y0, step, nx, ny, z }
  }
  const land = (x, y) => fine(...fromM(x, y)) - RIVER
  const near = grid(NEAR, 12, (x, y) => (wet(x, y) ? -4 : Math.max(land(x, y), 1.2)))
  const far = grid(FAR, 120, (x, y) => (x > mx0 && x < mx1 && y > my0 && y < my1 ? -40 : coarse(...fromM(x, y)) - RIVER))

  /* ---- houses */
  const houses = JSON.parse((await readFile(path.join(CACHE, 'houses-tbilisi.json'))).toString())
  const built = []
  for (const way of houses.elements) {
    if (!way.geometry || way.geometry.length < 4) continue
    const ring = way.geometry.slice(0, -1).map((g) => toM(g.lon, g.lat).map(round))
    const x = ring.reduce((a, p) => a + p[0], 0) / ring.length
    const y = ring.reduce((a, p) => a + p[1], 0) / ring.length
    if (x < mx0 || x > mx1 || y < my0 || y > my1 || wet(x, y)) continue
    // The tower and the wheel are in the data as houses too; town.py builds them as what they are.
    if ([[44.78677, 41.69505], [44.78555, 41.69585]].some(([lon, lat]) => Math.hypot(x - toM(lon, lat)[0], y - toM(lon, lat)[1]) < 70) || parseFloat(way.tags?.height) > 90) continue
    let area = 0
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
    if (Math.abs(area) < 30) continue
    if (area < 0) ring.reverse()
    // The old town is low; further out the blocks stand taller.
    const old = Math.hypot(x + 250, y + 300) < 750
    const tags = way.tags ?? {}
    const some = hash(way.id % 1000003, 11)
    const levels = Number(tags['building:levels']) || (old ? 2 + Math.floor(some * 2) : 3 + Math.floor(some * some * 6))
    const height = parseFloat(tags.height) || Math.min(levels, 30) * 3.1 + 0.8
    built.push({ ring, z: round(Math.max(land(x, y), 1.2)), h: round(height), old: old ? 1 : 0, seed: round(hash(way.id % 1000003, 5) * 1000) / 1 })
  }

  /* ---- streets */
  const [rs, rw] = [fromM(0, my0)[1], fromM(mx0, 0)[0]]
  const [rn, re] = [fromM(0, my1)[1], fromM(mx1, 0)[0]]
  const roads = await overpass('town-roads.json', `[out:json][timeout:120];way["highway"](${rs.toFixed(4)},${rw.toFixed(4)},${rn.toFixed(4)},${re.toFixed(4)});out geom tags;`)
  const WIDTH = { motorway: 16, trunk: 16, primary: 15, secondary: 12, tertiary: 10, residential: 7, living_street: 6, unclassified: 7, pedestrian: 7, service: 4, footway: 2.5, path: 2, steps: 2.5 }
  const streets = []
  for (const way of roads.elements) {
    const width = WIDTH[way.tags?.highway]
    if (!width || !way.geometry || way.tags.tunnel === 'yes') continue
    const line = way.geometry.map((g) => toM(g.lon, g.lat))
    // A one-way street is listed in the direction its cars drive.
    const oneway = way.tags.oneway === 'yes' || way.tags.oneway === '-1' || way.tags.junction === 'roundabout' ? 1 : 0
    if (way.tags.oneway === '-1') line.reverse()
    // A point at least every ten metres, so it can lie on the ground.
    const points = [line[0]]
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]]
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10)
      for (let k = 1; k <= n; k++) points.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
    }
    const bridge = way.tags.bridge ? 1 : 0
    streets.push({ width, kind: way.tags.highway, oneway, lit: width >= 4 ? 1 : 0, points: points.map(([x, y]) => [round(x), round(y), round(bridge ? Math.max(land(x, y), 9) : Math.max(land(x, y), 1.2))]) })
  }

  /* ---- woods near by, and where the city goes on in the distance */
  const woods = await cover('near', NEAR, 10, 0)
  const trees = []
  for (let j = 0; j < woods.ny; j++)
    for (let i = 0; i < woods.nx; i++) {
      const cls = woods.data[j * woods.nx + i]
      // Trees where there is wood, a few among the grass and bushes, and in the gaps of the town.
      const share = cls === 10 ? 0.62 : cls === 20 || cls === 30 ? 0.14 : cls === 50 ? 0.015 : 0
      if (hash(i, j) >= share) continue
      const x = mx0 + (i + hash(i + 7919, j)) * 10
      const y = my0 + (j + hash(i, j + 104729)) * 10
      if (wet(x, y)) continue
      trees.push([round(x), round(y), round(land(x, y)), round(2.6 + hash(i * 3, j * 5) * 2.8)])
    }
  const wide = await cover('far', FAR, 60, 2)
  const lamps = []
  for (let j = 0; j < wide.ny; j++)
    for (let i = 0; i < wide.nx; i++) {
      if (wide.data[j * wide.nx + i] !== 50 || hash(i + 31, j + 17) > 0.34) continue
      const x = FAR[0] + (i + hash(i, j + 3)) * 60
      const y = FAR[1] + (j + hash(i + 3, j)) * 60
      if (x > mx0 && x < mx1 && y > my0 && y < my1) continue
      lamps.push([round(x), round(y), round(coarse(...fromM(x, y)) - RIVER + 6)])
    }

  /** Where the landmarks stand, on the ground. */
  const sites = Object.fromEntries(
    Object.entries({
      tower: [44.78677, 41.69505],
      wheel: [44.78555, 41.69585],
      station: [44.78775, 41.69535],
      foot: [44.79345, 41.69455],
      mamadaviti: [44.79135, 41.69385],
      sioni: [44.80785, 41.6921],
      anchiskhati: [44.80665, 41.69545],
      bridge: [44.80866, 41.69305],
    }).map(([name, [lon, lat]]) => {
      const [x, y] = toM(lon, lat)
      return [name, [round(x), round(y), round(fine(lon, lat) - RIVER)]]
    }),
  )

  await writeFile(path.join(WORK, 'scene.json'), JSON.stringify({ near, far, rivers: rivers.map((r) => r.map((p) => p.map(round))), houses: built, streets, trees, lamps, sites }))
  console.log(`${built.length} houses, ${streets.length} streets, ${trees.length} trees, ${lamps.length} far lamps, ${rivers.length} waters`)
  console.log('sites', JSON.stringify(sites))
}

/* ------------------------------------------------------------------ pack */

const FORMS = { wide: { w: 2400, h: 1209 }, tall: { w: 1200, h: 2048 } }
const COLUMNS = 40
/** The colour the far air of the evening takes, with the lamps on and off. */
const AIR = { town: [66, 64, 96], off: [44, 46, 74] }

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Lets what is far sink into the air of the evening. Lamps shine through it better than walls. */
function haze(rgb, near, air) {
  for (let i = 0; i < near.length; i++) {
    const luma = (rgb[i * 3] * 0.21 + rgb[i * 3 + 1] * 0.72 + rgb[i * 3 + 2] * 0.07) / 255
    const amount = 0.55 * smoothstep(0.52, 0.04, near[i] / 255) * (1 - 0.75 * smoothstep(0.45, 0.85, luma))
    if (!amount) continue
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] += (air[c] - rgb[i * 3 + c]) * amount
  }
}

/** The light that spills round bright things, as it does in a camera. */
async function bloom(rgb, w, h) {
  const bright = Buffer.alloc(w * h * 3)
  for (let i = 0; i < w * h; i++) {
    const top = Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2])
    const share = smoothstep(190, 250, top)
    if (share) for (let c = 0; c < 3; c++) bright[i * 3 + c] = rgb[i * 3 + c] * share
  }
  const blurred = (sigma) => sharp(bright, { raw: { width: w, height: h, channels: 3 } }).blur(sigma).raw().toBuffer()
  const [close, wide] = await Promise.all([blurred(w / 600), blurred(w / 140)])
  for (let i = 0; i < w * h * 3; i++) {
    const glow = Math.min(255, close[i] * 0.5 + wide[i] * 0.55)
    rgb[i] = 255 - ((255 - rgb[i]) * (255 - glow)) / 255
  }
}

/**
 * The picture of light ids for the browser: red says what a pixel is (see town.py), green sets every window apart,
 * so that each one can be switched by itself. The ids reach one pixel further than the light, to cover its soft edge.
 */
function lights(ids, w, h) {
  const grown = Uint8Array.from(ids)
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      if (!ids[i]) grown[i] = ids[i - 1] || ids[i + 1] || ids[i - w] || ids[i + w]
    }
  const out = Buffer.alloc(w * h * 3)
  const done = new Uint8Array(w * h)
  const stack = []
  let count = 0
  for (let start = 0; start < w * h; start++) {
    if (done[start] || !grown[start]) continue
    const group = Math.floor(hash(++count, 7) * 256)
    const id = grown[start]
    done[start] = 1
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()
      out[i * 3] = id
      out[i * 3 + 1] = group
      const x = i % w
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h || done[j] || grown[j] !== id) continue
        done[j] = 1
        stack.push(j)
      }
    }
  }
  return { out, count }
}

/** The people and the cars on one sheet, the cars below the people. */
async function sheet() {
  const life = JSON.parse((await readFile(path.join(WORK, 'life.json'))).toString())
  const size = ({ cell, columns, rows }) => [cell[0] * columns, cell[1] * rows]
  const [pw, ph] = size(life.people)
  const [cw, ch] = size(life.cars)
  const [width, height] = [Math.max(pw, cw), ph + ch]
  const file = await sharp({ create: { width, height, channels: 4, background: '#0000' } })
    .composite([
      { input: path.join(WORK, 'people.png'), left: 0, top: 0 },
      { input: path.join(WORK, 'cars.png'), left: 0, top: ph },
    ])
    .webp({ quality: 84, alphaQuality: 88, effort: 6 })
    .toFile(path.join(OUT, 'life.webp'))
  console.log(`life ${width}x${height} ${Math.round(file.size / 1024)} KB`)
  const strip = ({ cell, metres, ground, columns }, top) => ({ cell, metres, ground, columns, top })
  return {
    size: [width, height],
    people: { ...strip(life.people, 0), outfits: life.people.outfits, headings: life.people.headings, steps: life.people.steps },
    cars: { ...strip(life.cars, ph), colors: life.cars.colors, headings: life.cars.headings },
  }
}

/** The town with the evening in it but the lamps not yet changed by the browser: the GeoWay site lays it over the sky. */
const finished = (rgb, alpha, w, h, form) =>
  sharp(rgb, { raw: { width: w, height: h, channels: 3 } })
    .joinChannel(alpha, { raw: { width: w, height: h, channels: 1 } })
    .png()
    .toFile(path.join(WORK, `done-${form}-town.png`))

/** The wide view once more, larger, for the foot of the GeoWay site. It is as near as the wide one, pixel for pixel. */
async function footer() {
  const big = path.join(WORK, 'render-footer-town.png')
  if (!existsSync(big)) return
  const { width, height } = await sharp(big).metadata()
  const alpha = await sharp(big).extractChannel(3).raw().toBuffer()
  const near = await sharp(path.join(WORK, 'render-wide-near.png')).extractChannel(0).resize(width, height, { fit: 'fill' }).toColourspace('b-w').raw().toBuffer()
  const town = await sharp(big).flatten({ background: '#000' }).raw().toBuffer()
  haze(town, near, AIR.town)
  await bloom(town, width, height)
  await finished(town, alpha, width, height, 'footer')
}

async function pack() {
  await mkdir(OUT, { recursive: true })
  const numbers = {}
  for (const [form, { w, h }] of Object.entries(FORMS)) {
    const load = (name) => path.join(WORK, `render-${form}-${name}.png`)
    const info = await sharp(load('town')).metadata()
    if (info.width !== w || info.height !== h) throw new Error(`${form}: ${info.width}x${info.height}`)
    const channel = (name, i) => sharp(load(name)).extractChannel(i).raw().toBuffer()
    const [alpha, near, veil, ids] = await Promise.all([channel('town', 3), channel('near', 0), channel('veil', 0), channel('ids', 0)])
    const flat = (name) => sharp(load(name)).flatten({ background: '#000' }).raw().toBuffer()
    const [town, off] = await Promise.all([flat('town'), flat('off')])
    haze(town, near, AIR.town)
    haze(off, near, AIR.off)
    await bloom(town, w, h)
    await finished(town, alpha, w, h, form)

    const [mw, mh] = [w / 2, Math.round(h / 2)]
    // One channel in, one out: left to itself sharp would hand back three.
    const half = (data) => sharp(data, { raw: { width: w, height: h, channels: 1 } }).resize(mw, mh, { fit: 'fill' }).toColourspace('b-w').raw().toBuffer()
    const [land, depth, glass] = await Promise.all([half(alpha), half(near), half(veil)])
    // Red says what is town and what is sky, green how near it is, blue how near with what can be seen through.
    const maps = Buffer.alloc(mw * mh * 3)
    for (let i = 0; i < mw * mh; i++) [maps[i * 3], maps[i * 3 + 1], maps[i * 3 + 2]] = [land[i], depth[i], glass[i]]
    const code = lights(ids, w, h)

    const save = async (picture, name, options) => {
      const file = await picture.webp({ effort: 6, ...options }).toFile(path.join(OUT, `dusk-${form}-${name}.webp`))
      return `${name} ${Math.round(file.size / 1024)} KB`
    }
    const raw = (data, width, height) => sharp(data, { raw: { width, height, channels: 3 } })
    console.log(
      form,
      `${code.count} lights,`,
      (
        await Promise.all([
          save(sharp(load('sky')).removeAlpha().resize(Math.round(w * 0.75)), 'sky', { quality: 90, smartSubsample: true }),
          save(raw(town, w, h), 'town', { quality: 84, smartSubsample: true }),
          save(raw(off, w, h), 'off', { quality: 76, smartSubsample: true }),
          // Numbers, not colours: kept exact, or one channel would bleed into the other.
          save(raw(maps, mw, mh), 'maps', { lossless: true }),
          save(raw(code.out, w, h), 'ids', { lossless: true }),
        ])
      ).join(', '),
    )

    // How far down the sky reaches in each column, as a share of the height.
    const top = (x) => {
      let y = 0
      while (y < h - 1 && alpha[y * w + x] < 128) y++
      return y
    }
    const outline = Array.from({ length: COLUMNS }, (_, c) => {
      let min = h
      for (let x = Math.floor((c * w) / COLUMNS); x < Math.floor(((c + 1) * w) / COLUMNS); x += 2) min = Math.min(min, top(x))
      return +(min / h).toFixed(3)
    })
    const { tower, ...moving } = JSON.parse((await readFile(path.join(WORK, `marks-${form}.json`))).toString())
    await writeFile(path.join(OUT, `life-${form}.json`), JSON.stringify(moving))
    const sunset = form === 'wide' ? 0.77 : 0.75
    numbers[form] = { w, h, tower: tower.map((v) => +v.toFixed(3)), hills: +(top(Math.round(sunset * w)) / h).toFixed(4), outline }
  }
  await footer()
  numbers.life = await sheet()
  await writeFile(path.join(ROOT, 'src/content/evening.json'), JSON.stringify(numbers, null, 2) + '\n')
  console.log(JSON.stringify(Object.fromEntries(Object.entries(FORMS).map(([f]) => [f, { tower: numbers[f].tower, hills: numbers[f].hills }]))))
}

const step = process.argv[2]
if (step === 'data') await data()
else if (step === 'pack') await pack()
else console.log('node scripts/build-town.mjs data | pack')
