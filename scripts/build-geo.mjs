/**
 * Turns open map data into the small drawings the site needs. Needed only when the drawings change:
 * the result, src/content/geo.json, is committed.
 *
 *   node scripts/build-geo.mjs
 *
 * Sources (cached in assets-src/geo, which git ignores):
 *   heights   Terrain Tiles on AWS Open Data (SRTM, courtesy of the U.S. Geological Survey)
 *   river     OpenStreetMap through the Overpass API, (c) OpenStreetMap contributors, ODbL
 *   road      OpenStreetMap through the OSRM demo server, (c) OpenStreetMap contributors, ODbL
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const CACHE = path.resolve('assets-src/geo')
const AGENT = { 'User-Agent': 'portfolio-geo-script/1.0' }
await mkdir(CACHE, { recursive: true })

async function cached(name, load) {
  const file = path.join(CACHE, name)
  try {
    return await readFile(file)
  } catch {
    const data = await load()
    await writeFile(file, data)
    return data
  }
}
async function get(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...AGENT, ...init.headers }, signal: AbortSignal.timeout(45000) })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return Buffer.from(await res.arrayBuffer())
}

/** Public Overpass servers are often busy: ask the next one. */
async function overpass(query) {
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
}

/* ------------------------------------------------------------------ heights */

const N = 256
const tileX = (lon, z) => ((lon + 180) / 360) * 2 ** z
const tileY = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z

async function heights(z, west, south, east, north) {
  const [x0, x1] = [Math.floor(tileX(west, z)), Math.floor(tileX(east, z))]
  const [y0, y1] = [Math.floor(tileY(north, z)), Math.floor(tileY(south, z))]
  const width = (x1 - x0 + 1) * N
  const grid = new Float32Array(width * (y1 - y0 + 1) * N)
  const jobs = []
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push({ x, y })
  await Promise.all(
    jobs.map(async ({ x, y }) => {
      const png = await cached(`t-${z}-${x}-${y}.png`, () => get(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`))
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const p = (j * N + i) * info.channels
          grid[((y - y0) * N + j) * width + (x - x0) * N + i] = data[p] * 256 + data[p + 1] + data[p + 2] / 256 - 32768
        }
    }),
  )
  console.log(`heights z${z}: ${jobs.length} tiles`)
  const h = grid.length / width
  return (lon, lat) => {
    const px = Math.min(width - 1.001, Math.max(0, (tileX(lon, z) - x0) * N - 0.5))
    const py = Math.min(h - 1.001, Math.max(0, (tileY(lat, z) - y0) * N - 0.5))
    const [i, j] = [Math.floor(px), Math.floor(py)]
    const [u, v] = [px - i, py - j]
    const at = (a, b) => grid[b * width + a]
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
  }
}

/* ------------------------------------------------------------------ helpers */

const KM_LAT = 111.13
const kmLon = (lat) => 111.32 * Math.cos((lat * Math.PI) / 180)

/** Ramer-Douglas-Peucker in whatever units the points use. */
function simplify(points, tolerance) {
  if (points.length < 3) return points
  const [a, b] = [points[0], points[points.length - 1]]
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy) || 1e-9
  let worst = 0
  let index = 0
  for (let i = 1; i < points.length - 1; i++) {
    const d = Math.abs((points[i][0] - a[0]) * dy - (points[i][1] - a[1]) * dx) / len
    if (d > worst) [worst, index] = [d, i]
  }
  if (worst <= tolerance) return [a, b]
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)]
}
const round = (v, digits) => Number(v.toFixed(digits))

/* ------------------------------------------------------------------ Tbilisi to Gergeti */

const ORIGIN = { lon: 44.65, lat: 41.62 }
const toKm = (lon, lat) => [(lon - ORIGIN.lon) * kmLon(42.2), (lat - ORIGIN.lat) * KM_LAT]
const fromKm = (x, y) => [ORIGIN.lon + x / kmLon(42.2), ORIGIN.lat + y / KM_LAT]

const PLACES = [
  { name: 'Tbilisi', lon: 44.8015, lat: 41.6934 },
  { name: 'Mtskheta', lon: 44.7188, lat: 41.8451 },
  { name: 'Ananuri', lon: 44.7032, lat: 42.1636 },
  { name: 'Gudauri', lon: 44.4793, lat: 42.4772 },
  { name: 'Stepantsminda', lon: 44.6429, lat: 42.6569 },
  { name: 'Gergeti', lon: 44.6203, lat: 42.6625 },
]

async function journey() {
  const height = await heights(9, 43.6, 41.55, 45.7, 42.95)
  // Ridges: the highest ground in each 4 km strip, the way it stacks up when you look north.
  const [half, step, strip, count] = [75, 0.75, 4, 32]
  const ridges = []
  for (let r = 0; r < count; r++) {
    const y = r * strip
    const line = []
    for (let x = -half; x <= half; x += step) {
      let top = 0
      for (let d = 0; d < strip; d += 0.4) top = Math.max(top, height(...fromKm(x, y + d)))
      line.push(Math.round(top))
    }
    ridges.push(line)
  }

  const via = PLACES.map((p) => `${p.lon},${p.lat}`).join(';')
  const json = JSON.parse((await cached('route.json', () => get(`https://router.project-osrm.org/route/v1/driving/${via}?overview=full&geometries=geojson`))).toString())
  const road = json.routes[0].geometry.coordinates.map(([lon, lat]) => toKm(lon, lat))
  // Smooth hairpins a little, then keep only what the eye can see.
  const line = simplify(road, 0.05).map(([x, y]) => [round(x, 2), round(y, 2), Math.round(height(...fromKm(x, y)))])
  console.log(`road: ${road.length} points, ${line.length} kept, ${Math.round(json.routes[0].distance / 1000)} km`)
  const places = PLACES.map((p) => {
    const [x, y] = toKm(p.lon, p.lat)
    return { name: p.name, x: round(x, 2), y: round(y, 2), z: Math.round(height(p.lon, p.lat)) }
  })
  let peak = { z: 0 }
  for (let lon = 44.4; lon < 44.65; lon += 0.002) for (let lat = 42.62; lat < 42.75; lat += 0.002) {
    const z = height(lon, lat)
    if (z > peak.z) peak = { z: Math.round(z), at: toKm(lon, lat).map((v) => round(v, 2)) }
  }
  console.log('places', places.map((p) => `${p.name} ${p.z}`).join(', '), '| Kazbek', peak)
  return { half, step, strip, ridges, road: line, places, peak: { x: peak.at[0], y: peak.at[1], z: peak.z } }
}

/* ------------------------------------------------------------------ Tbilisi and its districts */

const DISTRICTS = [
  { name: 'Gldani', lon: 44.8226, lat: 41.7935 },
  { name: 'Temka', lon: 44.8486, lat: 41.7772 },
  { name: 'Mukhiani', lon: 44.8437, lat: 41.8012 },
  { name: 'Dighomi', lon: 44.7702, lat: 41.7648 },
  { name: 'Saburtalo', lon: 44.7553, lat: 41.7252 },
  { name: 'Didube', lon: 44.7826, lat: 41.7402 },
  { name: 'Isani-Samgori', lon: 44.8462, lat: 41.6883 },
  { name: 'Varketili', lon: 44.8757, lat: 41.6995 },
  { name: 'Mtskheta', lon: 44.7188, lat: 41.8451 },
  { name: 'Dusheti', lon: 44.6941, lat: 42.0853 },
  { name: 'Gardabani', lon: 45.0929, lat: 41.4606 },
]

async function city() {
  const query = `[out:json][timeout:40];way["waterway"="river"]["name"~"მტკვარი|Kür|Kura"](41.40,44.45,42.0,45.25);out geom;`
  const json = JSON.parse((await cached('river.json', () => overpass(query))).toString())
  const ways = json.elements.filter((e) => e.type === 'way').map((e) => e.geometry.map((g) => [g.lon, g.lat]))
  console.log('river ways', ways.length, 'points', ways.reduce((n, w) => n + w.length, 0))
  // Join the pieces end to end.
  const chains = ways.map((w) => [...w])
  // Bridges and weirs cut the river into pieces with small gaps. Longest pieces first, so side arms stay out.
  chains.sort((a, b) => b.length - a.length)
  const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.009
  for (let merged = true; merged; ) {
    merged = false
    outer: for (let i = 0; i < chains.length; i++)
      for (let j = 0; j < chains.length; j++) {
        if (i === j || !same(chains[i][chains[i].length - 1], chains[j][0])) continue
        chains[i].push(...chains[j].slice(1))
        chains.splice(j, 1)
        merged = true
        break outer
      }
  }
  chains.sort((a, b) => b.length - a.length)
  console.log('chains', chains.slice(0, 4).map((c) => `${c.length} ${c[0].map((v) => v.toFixed(3))} to ${c[c.length - 1].map((v) => v.toFixed(3))}`))
  const km = (lon, lat) => [(lon - 44.8) * kmLon(41.72), (41.72 - lat) * KM_LAT]
  const river = simplify(chains[0].map(([lon, lat]) => km(lon, lat)), 0.05).map(([x, y]) => [round(x, 2), round(y, 2)])

  // Main streets as one hairline drawing: pieces of the same road joined, then simplified to about 40 m.
  const roadsQuery = `[out:json][timeout:40];way["highway"~"^(motorway|trunk|primary|secondary)$"](41.635,44.66,41.835,44.93);out geom;`
  const roadsJson = JSON.parse((await cached('streets.json', () => overpass(roadsQuery))).toString())
  let streets = roadsJson.elements.filter((e) => e.type === 'way').map((e) => e.geometry.map((g) => [g.lon, g.lat]))
  const key = (p) => p.map((v) => v.toFixed(6)).join()
  const starts = new Map(streets.map((w) => [key(w[0]), w]))
  const used = new Set()
  const joined = []
  for (const way of [...streets].sort((a, b) => b.length - a.length)) {
    if (used.has(way)) continue
    used.add(way)
    const line = [...way]
    for (;;) {
      const next = starts.get(key(line[line.length - 1]))
      if (!next || used.has(next)) break
      used.add(next)
      line.push(...next.slice(1))
    }
    joined.push(line)
  }
  streets = joined
    .map((line) => simplify(line.map(([lon, lat]) => km(lon, lat)), 0.045))
    .filter((line) => line.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0) > 0.35)
    .map((line) => `M${line.map(([x, y]) => `${round(x, 2)},${round(y, 2)}`).join('L')}`)
  console.log('streets', streets.length, 'path', Math.round(streets.join('').length / 1024), 'KB')
  await writeFile(path.resolve('src/content/streets.json'), JSON.stringify({ path: streets.join('') }) + '\n')
  return { river, districts: DISTRICTS.map((d) => ({ name: d.name, x: round(km(d.lon, d.lat)[0], 2), y: round(km(d.lon, d.lat)[1], 2) })) }
}

/* ------------------------------------------------------------------ the skyline above the Old Town */

/** Real outline of the hills seen from the left bank: angle to the horizon per compass degree, in depth bands. */
async function skyline() {
  const height = await heights(13, 44.7, 41.64, 44.84, 41.74)
  const eye = { lon: 44.8135, lat: 41.6925 }
  const z = height(eye.lon, eye.lat) + 12
  const bands = [
    [250, 900],
    [900, 1900],
    [1900, 3600],
    [3600, 8000],
  ]
  const lines = bands.map(([near, far]) => {
    const line = []
    for (let a = 180; a <= 320; a += 0.5) {
      const rad = (a * Math.PI) / 180
      let top = -9
      for (let d = near; d < far; d += 20) {
        const lon = eye.lon + (Math.sin(rad) * d) / 1000 / kmLon(41.7)
        const lat = eye.lat + (Math.cos(rad) * d) / 1000 / KM_LAT
        top = Math.max(top, (Math.atan2(height(lon, lat) - z, d) * 180) / Math.PI)
      }
      line.push(round(top, 2))
    }
    return line
  })
  const bearing = (lon, lat) => {
    const dx = (lon - eye.lon) * kmLon(41.7)
    const dy = (lat - eye.lat) * KM_LAT
    return { azimuth: round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360, 1), km: round(Math.hypot(dx, dy), 2), rise: round((Math.atan2(height(lon, lat) - z, Math.hypot(dx, dy) * 1000) * 180) / Math.PI, 2) }
  }
  const marks = {
    tower: bearing(44.7853, 41.6957),
    funicular: bearing(44.7863, 41.6947),
    narikala: bearing(44.8087, 41.6879),
    mother: bearing(44.8046, 41.6881),
  }
  console.log('eye', Math.round(z), 'marks', JSON.stringify(marks))
  return { from: 180, step: 0.5, lines, marks }
}

const [journeyData, cityData, skylineData] = await Promise.all([journey(), city(), skyline()])
const out = path.resolve('src/content/geo.json')
await writeFile(out, JSON.stringify({ journey: journeyData, city: cityData, skyline: skylineData }) + '\n')
console.log('geo.json', Math.round((await readFile(out)).length / 1024), 'KB')
