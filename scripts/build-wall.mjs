/**
 * Makes the wall the bust stands in front of:
 *
 *   public/textures/wall.webp      painted plaster in the sun, a tile that repeats without a seam
 *   public/textures/window.webp    what a large studio window lets through: white is light, black is its frame
 *
 * The plaster is made of two scans by Amal Kumar for Poly Haven, both CC0. "Painted plaster wall" gives
 * the grain and the wear, "Clay plaster" the slow waves that a hand leaves. The light is worked in here,
 * low and from the upper left, because the page shows the wall as a plain picture.
 *
 * The window is drawn from scratch: one storey, one bay, and it repeats in both directions.
 *
 * Usage:  node scripts/build-wall.mjs      (fetches the scans into assets-src/wall when they are missing)
 */
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = path.join(ROOT, 'assets-src/wall')
const OUT = path.join(ROOT, 'public/textures')

/** The paint in full sun. White letters on it reach 4.5:1. */
const PAINT = '#4a7462'
const SIZE = 1200
/** How strongly the hand of the plasterer shows, and the grain of the paint. */
const WAVES = 0.0025
const GRAIN = 0.35

/* ------------------------------------------------------------------ the scans */

const SCANS = {
  colour: 'painted_plaster_wall/painted_plaster_wall_diff_4k.jpg',
  normal: 'painted_plaster_wall/painted_plaster_wall_nor_gl_4k.jpg',
  hollow: 'painted_plaster_wall/painted_plaster_wall_ao_4k.jpg',
  height: 'clay_plaster/clay_plaster_disp_4k.jpg',
}

async function scan(name) {
  const file = path.join(SOURCE, path.basename(SCANS[name]))
  if (!existsSync(file)) {
    const answer = await fetch(`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/4k/${SCANS[name]}`, { headers: { 'User-Agent': 'texture-build/1.0' } })
    if (!answer.ok) throw new Error(`Poly Haven answered ${answer.status} for ${SCANS[name]}`)
    await writeFile(file, Buffer.from(await answer.arrayBuffer()))
    console.log(`fetched ${path.basename(file)}`)
  }
  return sharp(file).resize(SIZE, SIZE, { kernel: 'lanczos3' }).toColourspace('srgb').removeAlpha().raw().toBuffer()
}

/* ------------------------------------------------------------------ the plaster */

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toScreen = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const wrap = (v) => (v + SIZE) % SIZE

/** Blurs around the edge of the tile, so it still fits itself afterwards. */
function soften(source, radius) {
  const across = new Float32Array(SIZE * SIZE)
  const result = new Float32Array(SIZE * SIZE)
  const span = 2 * radius + 1
  for (let y = 0; y < SIZE; y++) {
    let sum = 0
    for (let k = -radius; k <= radius; k++) sum += source[y * SIZE + wrap(k)]
    for (let x = 0; x < SIZE; x++) {
      across[y * SIZE + x] = sum / span
      sum += source[y * SIZE + wrap(x + radius + 1)] - source[y * SIZE + wrap(x - radius)]
    }
  }
  for (let x = 0; x < SIZE; x++) {
    let sum = 0
    for (let k = -radius; k <= radius; k++) sum += across[wrap(k) * SIZE + x]
    for (let y = 0; y < SIZE; y++) {
      result[y * SIZE + x] = sum / span
      sum += across[wrap(y + radius + 1) * SIZE + x] - across[wrap(y - radius) * SIZE + x]
    }
  }
  return result
}

async function plaster() {
  const [colour, normal, hollow, clay] = await Promise.all(['colour', 'normal', 'hollow', 'height'].map(scan))
  const linear = Float32Array.from({ length: 256 }, (_, i) => toLinear(i / 255))
  const paint = [1, 3, 5].map((i) => toLinear(parseInt(PAINT.slice(i, i + 2), 16) / 255))
  let height = Float32Array.from({ length: SIZE * SIZE }, (_, i) => clay[i * 3] / 255)
  for (let i = 0; i < 3; i++) height = soften(height, Math.round(SIZE / 220))

  let mean = 0
  for (let i = 0; i < SIZE * SIZE; i++) mean += linear[colour[i * 3 + 1]] / (SIZE * SIZE)
  const sun = [-0.62, 0.55, 0.56]
  const pixels = Buffer.alloc(SIZE * SIZE * 3)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x
      const slope = (a, b) => (height[a] - height[b]) * SIZE * 0.5 * WAVES
      const nx = (normal[i * 3] / 127.5 - 1) * GRAIN - slope(y * SIZE + wrap(x + 1), y * SIZE + wrap(x - 1))
      const ny = (normal[i * 3 + 1] / 127.5 - 1) * GRAIN + slope(wrap(y + 1) * SIZE + x, wrap(y - 1) * SIZE + x)
      const nz = normal[i * 3 + 2] / 127.5 - 1
      const light = Math.max(0, (nx * sun[0] + ny * sun[1] + nz * sun[2]) / Math.hypot(nx, ny, nz)) / sun[2]
      const wear = (linear[colour[i * 3 + 1]] / mean) ** 0.2
      for (let k = 0; k < 3; k++) {
        pixels[i * 3 + k] = Math.min(255, 255 * toScreen(paint[k] * wear * (0.2 * linear[hollow[i * 3]] + 0.8 * light)))
      }
    }
  }
  return sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 66, smartSubsample: true, effort: 6 }).toFile(path.join(OUT, 'wall.webp'))
}

/* ------------------------------------------------------------------ the window */

const BAY = 1000
const STOREY = 1330

/** Steel posts and thin bars, three panes by two. Under the sill the wall is solid, so the words down there stand in the shade. */
function frame() {
  const [post, lintel, sill, bar] = [27, 150, 904, 12]
  const solid = [
    [0, 0, BAY, lintel],
    [0, sill, BAY, STOREY - sill],
    [0, 0, post, STOREY],
    [BAY - post, 0, post, STOREY],
    [0, (lintel + sill) / 2 - bar / 2, BAY, bar],
    ...[1, 2].map((k) => [post + ((BAY - 2 * post) * k) / 3 - bar / 2, lintel, bar, sill - lintel]),
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BAY} ${STOREY}" width="1024" height="${Math.round(1.024 * STOREY)}">
    <rect width="${BAY}" height="${STOREY}" fill="#fff"/>${solid.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join('')}</svg>`
}

/** The sun is not a point, so nothing it draws from this far has a sharp edge. Blurred with its neighbours around it. */
async function shade() {
  const one = await sharp(Buffer.from(frame())).flatten({ background: '#fff' }).greyscale().png().toBuffer()
  const { width, height } = await sharp(one).metadata()
  const round9 = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => ({ input: one, left: (x + 1) * width, top: (y + 1) * height })))
  const sheet = await sharp({ create: { width: width * 3, height: height * 3, channels: 3, background: '#fff' } }).composite(round9).png().toBuffer()
  const soft = await sharp(sheet).blur(3.4).extract({ left: width, top: height, width, height }).png().toBuffer()
  return sharp(soft).greyscale().webp({ quality: 84, effort: 6 }).toFile(path.join(OUT, 'window.webp'))
}

await mkdir(SOURCE, { recursive: true })
await mkdir(OUT, { recursive: true })
const [wall, light] = await Promise.all([plaster(), shade()])
console.log(`wall.webp ${Math.round(wall.size / 1024)} KB, window.webp ${light.width}x${light.height} ${Math.round(light.size / 1024)} KB`)
