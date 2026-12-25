/**
 * Packs the pictures of the things the bust is made of into one picture:
 *
 *   public/textures/things.webp        for computers
 *   public/textures/things-small.webp  for phones, half the size
 *   src/content/things.json            where each of them is
 *
 * The pictures are renders of models made in Blender by scripts/blender/things.py, which puts them
 * into assets-src/things3d, outside the repository because of their size.
 *
 * Usage:  node scripts/build-things.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = path.join(ROOT, 'assets-src/things3d')
const OUT = path.join(ROOT, 'public/textures')
const SIZE = 2048
/** Free space around each picture. A shadow is a blurred copy of the thing and needs room to spread. */
const ROOM = 20

/** The longer side of each thing against the others, as large as it will ever be seen. */
const THINGS = {
  bezier: 320, brace: 330, browser: 370, cable: 360, cableBrick: 360, capacitor: 270, chip: 280, cursor: 300, floppy: 290, headphones: 350,
  keyA: 220, keyArrow: 220, keyBraces: 220, keyEnter: 300, keyEsc: 220, keyGt: 180, keyHash: 220, keyLt: 180, keySemi: 200, keyShift: 270,
  keySlash: 200, keyTab: 260, keyTags: 220, knob: 260, laptop: 380, led: 240, lens: 320, mouse: 340, pencil: 390, pennib: 300, phone: 340,
  pin: 270, plane: 330, ram: 380, server: 380, swatches: 340, switch: 230, terminal: 360, usb: 330,
}

const sources = await Promise.all(
  Object.entries(THINGS).map(async ([name, side]) => {
    const file = path.join(SOURCE, `${name}.png`)
    const { width, height } = await sharp(file).metadata()
    return { name, file, side, width, height }
  }),
)

/** Puts them on shelves, tallest first. Returns nothing when they do not fit. */
function pack(scale) {
  const boxes = sources
    .map((s) => {
      const k = Math.min(1, (s.side * scale) / Math.max(s.width, s.height))
      return { ...s, w: Math.round(s.width * k), h: Math.round(s.height * k) }
    })
    .sort((a, b) => b.h - a.h)
  let [x, y, shelf] = [0, 0, 0]
  for (const box of boxes) {
    if (x + box.w + ROOM * 2 > SIZE) [x, y, shelf] = [0, y + shelf, 0]
    Object.assign(box, { x: x + ROOM, y: y + ROOM })
    x += box.w + ROOM * 2
    shelf = Math.max(shelf, box.h + ROOM * 2)
  }
  return y + shelf <= SIZE ? boxes : null
}

let scale = 2
while (!pack(scale)) scale -= 0.01
const boxes = pack(scale)

const layers = await Promise.all(boxes.map(async (b) => ({ input: await sharp(b.file).resize(b.w, b.h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer(), left: b.x, top: b.y })))
const atlas = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: '#00000000' } }).composite(layers).png().toBuffer()
await mkdir(OUT, { recursive: true })
const [large, small] = await Promise.all([
  sharp(atlas).webp({ quality: 80, alphaQuality: 88, smartSubsample: true, effort: 6 }).toFile(path.join(OUT, 'things.webp')),
  sharp(atlas).resize(SIZE / 2).webp({ quality: 78, alphaQuality: 86, smartSubsample: true, effort: 6 }).toFile(path.join(OUT, 'things-small.webp')),
])

const part = (v) => +(v / SIZE).toFixed(5)
const cells = Object.fromEntries(
  boxes.sort((a, b) => a.name.localeCompare(b.name)).map((b) => [b.name, { x: part(b.x), y: part(b.y), w: part(b.w), h: part(b.h) }]),
)
const lines = Object.entries(cells).map(([name, cell]) => `    ${JSON.stringify(name)}: ${JSON.stringify(cell).replaceAll(':', ': ').replaceAll(',', ', ')}`)
await writeFile(path.join(ROOT, 'src/content/things.json'), `{\n  "room": ${part(ROOM)},\n  "large": ${large.size},\n  "small": ${small.size},\n  "cells": {\n${lines.join(',\n')}\n  }\n}\n`)
console.log(`scale ${scale.toFixed(2)}, things.webp ${Math.round(large.size / 1024)} KB, things-small.webp ${Math.round(small.size / 1024)} KB`)
