/**
 * Packs the marble bust, as scripts/blender/bust.py left it in assets-src/bust, into what the site loads:
 *
 *   public/models/bust.glb                  the shape, for every device
 *   public/textures/bust-color.avif         the colour of the stone
 *   public/textures/bust-surface.avif       how rough it is, how open to the room, how much light gets into it
 *   public/textures/bust-detail(-small).avif   its relief, smaller for phones
 *
 * The model is low poly, its detail is in the maps. On a desktop the browser also cuts every face into four
 * (src/gl/shape.ts), so the outline is round.
 *
 * The file holds ONE vertex buffer with two index lists on top of it:
 *   primitive 0  the surface
 *   primitive 1  the edges as the artist drew them, four to a face (the blueprint)
 *
 * Every vertex also carries baked data the marble shader needs:
 *   _smooth  a blurred normal, used to fake light scattering inside the stone
 *   _bake    r = ambient occlusion, for the things that sit on the stone
 *
 * The sizes of all files go to src/content/model.json, the loading dot counts with them.
 *
 * Usage:  npm run model      (after scripts/blender/bust.py, see its first lines)
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { cpus } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MODELS = path.join(ROOT, 'public/models')
const TEXTURES = path.join(ROOT, 'public/textures')
const SIZES = path.join(ROOT, 'src/content/model.json')
/** Raw sources stay out of `public`, or the site would ship them. */
const SOURCE = path.join(ROOT, 'assets-src/bust')
const MAPS = path.join(ROOT, 'assets-src/marble_bust_01/textures/marble_bust_01')

/* ------------------------------------------------------------------ worker: occlusion */

if (!isMainThread) {
  const { positions, indices, normals, from, to, rays } = workerData
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3))
  // The tree sorts the triangles in place, so every worker needs its own copy of the shared list.
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices).slice(), 1))
  const bvh = new MeshBVH(geometry)
  const P = new Float32Array(positions)
  const N = new Float32Array(normals)
  const out = new Uint8Array(to - from)

  // Cosine-weighted directions, shared by every vertex and rotated into its frame.
  const dirs = []
  for (let i = 0; i < rays; i++) {
    const u = (i + 0.5) / rays
    const phi = i * 2.399963229728653
    const r = Math.sqrt(u)
    dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - u)])
  }

  const ray = new THREE.Ray()
  const n = new THREE.Vector3()
  const t = new THREE.Vector3()
  const b = new THREE.Vector3()
  for (let i = from; i < to; i++) {
    n.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2])
    t.set(Math.abs(n.x) > 0.9 ? 0 : 1, Math.abs(n.x) > 0.9 ? 1 : 0, 0).cross(n).normalize()
    b.crossVectors(n, t)
    let ao = 0
    for (const d of dirs) {
      ray.direction.set(
        t.x * d[0] + b.x * d[1] + n.x * d[2],
        t.y * d[0] + b.y * d[1] + n.y * d[2],
        t.z * d[0] + b.z * d[1] + n.z * d[2],
      )
      ray.origin.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).addScaledVector(n, 0.0035)
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, 1.1)
      if (hit) ao += 1 - Math.min(1, hit.distance / 1.1) ** 0.6
    }
    out[i - from] = Math.round(255 * Math.max(0, 1 - ao / rays))
  }
  parentPort.postMessage(out, [out.buffer])
} else {
  await main()
}

/* ------------------------------------------------------------------ main thread */

async function main() {
  const { MeshoptEncoder: encoder } = await import('meshoptimizer')
  await encoder.ready
  if (!existsSync(path.join(SOURCE, 'mesh.json'))) {
    console.error(`Nothing to pack in ${path.relative(ROOT, SOURCE)}. Run scripts/blender/bust.py first.`)
    process.exit(1)
  }

  console.time('total')
  const mesh = await load()
  const sizes = { 'bust.glb': await build(mesh, encoder), ...(await maps(mesh)) }
  await writeFile(SIZES, JSON.stringify(sizes, null, 2) + '\n')
  console.timeEnd('total')
}

/** The arrays bust.py wrote, one after the other. */
async function load() {
  const info = JSON.parse(await readFile(path.join(SOURCE, 'mesh.json'), 'utf8'))
  const buffer = await readFile(path.join(SOURCE, 'mesh.bin'))
  let offset = buffer.byteOffset
  const take = (Type, length) => {
    const out = new Type(buffer.buffer.slice(offset, offset + length * Type.BYTES_PER_ELEMENT))
    offset += length * Type.BYTES_PER_ELEMENT
    return out
  }
  const n = info.vertices
  return {
    info,
    positions: take(Float32Array, n * 3),
    normals: take(Float32Array, n * 3),
    uvs: take(Float32Array, n * 2),
    tangents: take(Float32Array, n * 4),
    weld: take(Uint32Array, n),
    triangles: take(Uint32Array, info.triangles * 3),
    edges: take(Uint32Array, info.edges * 2),
  }
}

/** Laplacian blur over the stone, seams and all: what the light "sees" once it has scattered through it. */
function blurNormals(normals, weld, idx, passes) {
  const count = Math.max(...weld) + 1
  let src = new Float32Array(count * 3)
  for (let i = 0; i < weld.length; i++) for (let k = 0; k < 3; k++) src[weld[i] * 3 + k] += normals[i * 3 + k]
  const unit = (n) => {
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1
      n[i] /= l
      n[i + 1] /= l
      n[i + 2] /= l
    }
    return n
  }
  unit(src)
  for (let pass = 0; pass < passes; pass++) {
    const dst = Float32Array.from(src)
    for (let i = 0; i < idx.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = weld[idx[i + k]] * 3
        const b = weld[idx[i + ((k + 1) % 3)]] * 3
        for (let c = 0; c < 3; c++) {
          dst[a + c] += src[b + c]
          dst[b + c] += src[a + c]
        }
      }
    }
    src = unit(dst)
  }
  const out = new Float32Array(weld.length * 3)
  for (let i = 0; i < weld.length; i++) out.set(src.subarray(weld[i] * 3, weld[i] * 3 + 3), i * 3)
  return out
}

async function build(mesh, encoder) {
  const { positions, normals, uvs, tangents } = mesh
  const surface = Uint32Array.from(mesh.triangles)
  const smooth = blurNormals(normals, mesh.weld, surface, 1)
  const ao = await occlusion(positions, normals, surface, 72)

  // Order for the graphics card and for compression. The edges follow the vertices.
  const [remap, unique] = encoder.reorderMesh(surface, true, true)
  const reorder = (src, width, Type = Float32Array) => {
    const dst = new Type(unique * width)
    for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) dst.set(src.subarray(i * width, i * width + width), remap[i] * width)
    return dst
  }
  const edges = Uint32Array.from(mesh.edges, (v) => remap[v])
  const data = {
    positions: reorder(positions, 3),
    normals: reorder(normals, 3),
    smooth: reorder(smooth, 3),
    uvs: reorder(uvs, 2),
    tangents: reorder(tangents, 4),
    ao: reorder(ao, 1, Uint8Array),
    surface,
    edges,
    encoder,
  }
  const glb = encodeGlb(data)
  await mkdir(MODELS, { recursive: true })
  await writeFile(path.join(MODELS, 'bust.glb'), glb)
  console.log(`bust.glb         ${surface.length / 3} triangles, ${unique} vertices, ${edges.length / 2} edges, ${(glb.length / 1024) | 0} KB`)
  return glb.length
}

async function occlusion(positions, normals, indices, rays) {
  const share = (a) => {
    const s = new SharedArrayBuffer(a.byteLength)
    new a.constructor(s).set(a)
    return s
  }
  const data = { positions: share(positions), normals: share(normals), indices: share(indices), rays }
  const count = positions.length / 3
  // Half the cores: quick, and the machine stays usable.
  const threads = Math.max(1, Math.floor(cpus().length / 2))
  const chunk = Math.ceil(count / threads)
  const parts = await Promise.all(
    Array.from({ length: threads }, (_, i) => {
      const from = Math.min(count, i * chunk)
      const to = Math.min(count, from + chunk)
      return new Promise((resolve, reject) => {
        const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { ...data, from, to } })
        worker.once('message', resolve)
        worker.once('error', reject)
      })
    }),
  )
  const out = new Uint8Array(count)
  parts.forEach((part, i) => out.set(part, Math.min(count, i * chunk)))
  return out
}

/* ------------------------------------------------------------------ the maps */

/**
 * colour   the picture of the stone
 * surface  r: how rough it is, g: how much of the room it sees, b: how much light gets under its skin
 * detail   r, g: how its surface leans (the normal map, without the third number, which follows from the two)
 */
async function maps({ info }) {
  const { default: sharp } = await import('sharp')
  const grey = async (input, size, raw) => sharp(input, raw ? { raw } : undefined).resize(size, size).extractChannel(0).raw().toBuffer()
  const raw = (buffer, size) => sharp(buffer, { raw: { width: size, height: size, channels: 3 } })
  const pack = (size, channels) => {
    const packed = Buffer.alloc(size * size * 3)
    for (let i = 0; i < size * size; i++) for (let k = 0; k < channels.length; k++) packed[i * 3 + k] = channels[k][i]
    return raw(packed, size)
  }
  const sizes = {}
  await mkdir(TEXTURES, { recursive: true })
  const save = async (name, image, quality) => {
    const out = path.join(TEXTURES, name)
    // Full colour resolution: the channels of the last two hold different things.
    await image.avif({ quality, chromaSubsampling: '4:4:4', effort: 7 }).toFile(out)
    sizes[name] = (await stat(out)).size
    console.log(`${name.padEnd(24)} ${(sizes[name] / 1024) | 0} KB`)
  }

  await save('bust-color.avif', sharp(`${MAPS}_diff_4k.jpg`).resize(1024, 1024).removeAlpha(), 60)

  const S = 512
  const ao = await readFile(path.join(SOURCE, 'ao.raw'))
  const surface = await Promise.all([grey(`${MAPS}_rough_4k.jpg`, S), grey(ao, S, { width: info.ao, height: info.ao, channels: 3 }), grey(`${MAPS}_mask_4k.png`, S)])
  await save('bust-surface.avif', pack(S, surface), 60)

  const normal = await readFile(path.join(SOURCE, 'normal.raw'))
  const source = { width: info.normal, height: info.normal, channels: 3 }
  for (const [name, size, quality] of [['bust-detail.avif', 2048, 55], ['bust-detail-small.avif', 1024, 65]]) {
    const small = await sharp(normal, { raw: source }).resize(size, size, { kernel: 'mitchell' }).raw().toBuffer()
    for (let i = 2; i < small.length; i += 3) small[i] = 0
    await save(name, raw(small, size), quality)
  }
  return sizes
}

/* ------------------------------------------------------------------ GLB writer */

function encodeGlb({ positions, normals, smooth, uvs, tangents, ao, surface, edges, encoder }) {
  const count = positions.length / 3
  const reach = positions.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

  const pos = new Int16Array(count * 4)
  const col = new Uint8Array(count * 4)
  const tex = new Uint16Array(count * 2)
  const nrm = new Float32Array(count * 4)
  const smo = new Float32Array(count * 4)
  const tan = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      pos[i * 4 + k] = Math.round((positions[i * 3 + k] / reach) * 32767)
      nrm[i * 4 + k] = normals[i * 3 + k]
      smo[i * 4 + k] = smooth[i * 3 + k]
    }
    tan.set(tangents.subarray(i * 4, i * 4 + 4), i * 4)
    for (let k = 0; k < 2; k++) tex[i * 2 + k] = Math.round(Math.min(1, Math.max(0, uvs[i * 2 + k])) * 65535)
    col[i * 4] = ao[i]
    col[i * 4 + 3] = 255
  }
  const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength)

  const views = []
  const accessors = []
  const chunks = []
  let offset = 0
  let rawOffset = 0
  const add = (source, itemCount, stride, mode, filter, accessor) => {
    const data = encoder.encodeGltfBuffer(bytes(source), itemCount, stride, mode)
    const padded = new Uint8Array(Math.ceil(data.length / 4) * 4)
    padded.set(data)
    const raw = itemCount * stride
    views.push({
      buffer: 1,
      byteOffset: rawOffset,
      byteLength: raw,
      ...(mode === 'ATTRIBUTES' ? { byteStride: stride, target: 34962 } : { target: 34963 }),
      extensions: {
        EXT_meshopt_compression: { buffer: 0, byteOffset: offset, byteLength: data.length, byteStride: stride, count: itemCount, mode, ...(filter ? { filter } : {}) },
      },
    })
    accessors.push({ bufferView: views.length - 1, count: itemCount, ...accessor })
    chunks.push(padded)
    offset += padded.length
    rawOffset += Math.ceil(raw / 4) * 4
    return accessors.length - 1
  }

  const range = (axis) => {
    let lo = 32767
    let hi = -32767
    for (let i = axis; i < pos.length; i += 4) {
      lo = Math.min(lo, pos[i])
      hi = Math.max(hi, pos[i])
    }
    return [lo, hi]
  }
  const r = [range(0), range(1), range(2)]
  const list = (indices, mode) => add(Uint32Array.from(indices), indices.length, 4, mode, null, { componentType: 5125, type: 'SCALAR' })

  const attributes = {
    POSITION: add(pos, count, 8, 'ATTRIBUTES', null, { componentType: 5122, normalized: true, type: 'VEC3', min: r.map((v) => v[0]), max: r.map((v) => v[1]) }),
    NORMAL: add(encoder.encodeFilterOct(nrm, count, 8, 12), count, 8, 'ATTRIBUTES', 'OCTAHEDRAL', { componentType: 5122, normalized: true, type: 'VEC3' }),
    TANGENT: add(encoder.encodeFilterOct(tan, count, 4, 8), count, 4, 'ATTRIBUTES', 'OCTAHEDRAL', { componentType: 5120, normalized: true, type: 'VEC4' }),
    TEXCOORD_0: add(tex, count, 4, 'ATTRIBUTES', null, { componentType: 5123, normalized: true, type: 'VEC2' }),
    _SMOOTH: add(encoder.encodeFilterOct(smo, count, 4, 8), count, 4, 'ATTRIBUTES', 'OCTAHEDRAL', { componentType: 5120, normalized: true, type: 'VEC3' }),
    _BAKE: add(col, count, 4, 'ATTRIBUTES', null, { componentType: 5121, normalized: true, type: 'VEC4' }),
  }
  const primitives = [
    { attributes, indices: list(surface, 'TRIANGLES'), mode: 4 },
    { attributes, indices: list(edges, 'INDICES'), mode: 1 },
  ]
  const json = {
    asset: { version: '2.0', generator: 'scripts/build-model.mjs' },
    extensionsUsed: ['KHR_mesh_quantization', 'EXT_meshopt_compression'],
    extensionsRequired: ['KHR_mesh_quantization', 'EXT_meshopt_compression'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'bust', mesh: 0, scale: [reach, reach, reach] }],
    meshes: [{ name: 'bust', primitives }],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }, { byteLength: rawOffset, extensions: { EXT_meshopt_compression: { fallback: true } } }],
  }

  const text = Buffer.from(JSON.stringify(json))
  const jsonChunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const bin = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)))
  const header = Buffer.alloc(12)
  header.write('glTF', 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + bin.length, 8)
  const chunkHeader = (length, type) => {
    const h = Buffer.alloc(8)
    h.writeUInt32LE(length, 0)
    h.writeUInt32LE(type, 4)
    return h
  }
  return Buffer.concat([header, chunkHeader(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHeader(bin.length, 0x004e4942), bin])
}
