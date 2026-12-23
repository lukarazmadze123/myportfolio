/**
 * Turns a raw scan (.stl / .obj / .glb) into the two files the site loads:
 *
 *   public/models/david.glb        desktop
 *   public/models/david-lite.glb   phones and weak GPUs
 *
 * Both hold ONE vertex buffer with three index ranges on top of it. Each is a
 * subset of the one before, so every state of the head shares the same points:
 *   primitive 0  the surface (marble)
 *   primitive 1  an even spread of its vertices (the glyph particles sit here)
 *   primitive 2  a coarse, regular cage of those (the blueprint)
 *
 * Every vertex also carries baked data the marble shader needs:
 *   _smooth  a blurred normal, used to fake light scattering inside the stone
 *   _bake    r = ambient occlusion, g = cavity (dirt in the chisel marks)
 *
 * The sizes of both files go to src/content/model.json, the loading dot counts with them.
 *
 * Usage:  npm run model -- path/to/scan.stl [--up z|y] [--face 317.5]
 */
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { cpus } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'public/models')
const SIZES = path.join(ROOT, 'src/content/model.json')
/** Raw scans stay out of `public`, or the site would ship them. */
const SOURCE_DIR = path.join(ROOT, 'assets-src')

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
  const out = new Uint8Array((to - from) * 2)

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
    let cavity = 0
    for (const d of dirs) {
      ray.direction.set(
        t.x * d[0] + b.x * d[1] + n.x * d[2],
        t.y * d[0] + b.y * d[1] + n.y * d[2],
        t.z * d[0] + b.z * d[1] + n.z * d[2],
      )
      ray.origin.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).addScaledVector(n, 0.0035)
      const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, 1.1)
      if (hit) {
        ao += 1 - Math.min(1, hit.distance / 1.1) ** 0.6
        if (hit.distance < 0.07) cavity += 1 - hit.distance / 0.07
      }
    }
    out[(i - from) * 2] = Math.round(255 * Math.max(0, 1 - ao / rays))
    out[(i - from) * 2 + 1] = Math.round(255 * Math.min(1, (cavity / rays) * 1.6))
  }
  parentPort.postMessage(out, [out.buffer])
} else {
  await main()
}

/* ------------------------------------------------------------------ main thread */

async function main() {
  const { MeshoptSimplifier, MeshoptEncoder } = await import('meshoptimizer')
  await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready])

  const args = process.argv.slice(2)
  const flag = (name, fallback) => {
    const i = args.indexOf(`--${name}`)
    return i >= 0 ? args[i + 1] : fallback
  }
  const up = flag('up', 'z')
  const face = (Number(flag('face', 317.5)) * Math.PI) / 180
  const input = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : await findSource()
  if (!input || !existsSync(input)) {
    console.error(`No model found. Put a .stl, .obj or .glb in ${path.relative(ROOT, SOURCE_DIR)} or pass a path.`)
    process.exit(1)
  }

  console.time('total')
  let { positions, indices } = await load(input)
  console.log(`source   ${path.basename(input)}  ${(indices.length / 3) | 0} triangles`)

  orient(positions, up, face)
  indices = removeStand(positions, indices)
  ;({ positions, indices } = compact(positions, indices))

  const normals = vertexNormals(positions, indices)

  const sizes = {}
  for (const target of [
    { file: 'david.glb', triangles: 210_000, points: 26_000, cage: 8_400, rays: 72 },
    { file: 'david-lite.glb', triangles: 64_000, points: 11_000, cage: 5_000, rays: 72 },
  ]) {
    sizes[target.file] = await build(target, positions, normals, indices, MeshoptSimplifier, MeshoptEncoder)
  }
  await writeFile(SIZES, JSON.stringify(sizes, null, 2) + '\n')
  console.timeEnd('total')
}

async function findSource() {
  for (const dir of [SOURCE_DIR, OUT]) {
    if (!existsSync(dir)) continue
    const files = await readdir(dir)
    const hit = files.find((f) => /\.(stl|obj)$/i.test(f)) ?? files.find((f) => /\.glb$/i.test(f) && !/^david(-lite)?\.glb$/.test(f))
    if (hit) return path.join(dir, hit)
  }
  return null
}

async function load(file) {
  const buffer = await readFile(file)
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  const ext = path.extname(file).toLowerCase()
  let geometry
  if (ext === '.stl') {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
    geometry = new STLLoader().parse(ab)
  } else if (ext === '.obj') {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
    const group = new OBJLoader().parse(buffer.toString('utf8'))
    geometry = largestGeometry(group)
  } else {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
    const { MeshoptDecoder } = await import('meshoptimizer')
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    const gltf = await loader.parseAsync(ab, '')
    gltf.scene.updateMatrixWorld(true)
    geometry = largestGeometry(gltf.scene)
  }
  const p = geometry.getAttribute('position')
  const flat = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    flat[i * 3] = p.getX(i)
    flat[i * 3 + 1] = p.getY(i)
    flat[i * 3 + 2] = p.getZ(i)
  }
  const index = geometry.index ? Uint32Array.from(geometry.index.array) : Uint32Array.from({ length: p.count }, (_, i) => i)
  return weld(flat, index)
}

function largestGeometry(root) {
  let best = null
  root.traverse((o) => {
    if (o.isMesh && (!best || o.geometry.attributes.position.count > best.attributes.position.count)) {
      best = o.geometry.clone().applyMatrix4(o.matrixWorld)
    }
  })
  return best
}

function weld(flat, index) {
  const size = bounds(flat).size
  const step = Math.max(...size) * 2e-6
  const table = new Map()
  const map = new Uint32Array(flat.length / 3)
  const out = []
  for (let i = 0; i < map.length; i++) {
    const key = `${Math.round(flat[i * 3] / step)},${Math.round(flat[i * 3 + 1] / step)},${Math.round(flat[i * 3 + 2] / step)}`
    let id = table.get(key)
    if (id === undefined) {
      id = out.length / 3
      table.set(key, id)
      out.push(flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2])
    }
    map[i] = id
  }
  const tris = []
  for (let i = 0; i < index.length; i += 3) {
    const a = map[index[i]]
    const b = map[index[i + 1]]
    const c = map[index[i + 2]]
    if (a !== b && b !== c && c !== a) tris.push(a, b, c)
  }
  return { positions: Float32Array.from(out), indices: Uint32Array.from(tris) }
}

function bounds(p) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[i + k])
      max[k] = Math.max(max[k], p[i + k])
    }
  }
  return { min, max, size: max.map((v, k) => v - min[k]) }
}

/** y up, face towards +z, two units tall, turning around the middle of the skull. */
function orient(p, up, face) {
  const d = [Math.sin(face), -Math.cos(face)]
  const r = [-d[1], d[0]]
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = [p[i], p[i + 1], p[i + 2]]
    if (up === 'z') {
      p[i] = x * r[0] + y * r[1]
      p[i + 1] = z
      p[i + 2] = x * d[0] + y * d[1]
    } else {
      p[i] = x * Math.cos(face) - z * Math.sin(face)
      p[i + 2] = x * Math.sin(face) + z * Math.cos(face)
    }
  }
  const b = bounds(p)
  const scale = 2 / b.size[1]
  // Pivot: centre of everything above the jaw, so the head turns on its own axis.
  const cut = b.min[1] + b.size[1] * 0.5
  const head = [Infinity, -Infinity, Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] < cut) continue
    head[0] = Math.min(head[0], p[i])
    head[1] = Math.max(head[1], p[i])
    head[2] = Math.min(head[2], p[i + 2])
    head[3] = Math.max(head[3], p[i + 2])
  }
  const cx = (head[0] + head[1]) / 2
  const cz = (head[2] + head[3]) / 2
  const cy = b.min[1] + b.size[1] * 0.64
  for (let i = 0; i < p.length; i += 3) {
    p[i] = (p[i] - cx) * scale
    p[i + 1] = (p[i + 1] - cy) * scale
    p[i + 2] = (p[i + 2] - cz) * scale
  }
}

/** The museum cast stands on a pole. Find it at the very bottom and cut it away. */
function removeStand(p, idx) {
  const b = bounds(p)
  let sx = 0
  let sz = 0
  let count = 0
  let x0 = Infinity
  let x1 = -Infinity
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] > b.min[1] + 0.006) continue
    sx += p[i]
    sz += p[i + 2]
    x0 = Math.min(x0, p[i])
    x1 = Math.max(x1, p[i])
    count++
  }
  if (count < 200) return idx
  const cx = sx / count
  const cz = sz / count
  const radius = ((x1 - x0) / 2) * 1.04
  const top = b.min[1] + 0.52
  const out = []
  let removed = 0
  for (let i = 0; i < idx.length; i += 3) {
    let inside = 0
    for (let k = 0; k < 3; k++) {
      const v = idx[i + k] * 3
      if (p[v + 1] < top && Math.hypot(p[v] - cx, p[v + 2] - cz) < radius) inside++
    }
    if (inside === 3) removed++
    else out.push(idx[i], idx[i + 1], idx[i + 2])
  }
  console.log(`stand    centre ${cx.toFixed(2)}, ${cz.toFixed(2)}  radius ${radius.toFixed(2)}  removed ${removed} triangles`)
  return largestIsland(p.length / 3, Uint32Array.from(out))
}

function largestIsland(vertexCount, idx) {
  const parent = Uint32Array.from({ length: vertexCount }, (_, i) => i)
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]]
      a = parent[a]
    }
    return a
  }
  for (let i = 0; i < idx.length; i += 3) {
    const a = find(idx[i])
    parent[find(idx[i + 1])] = a
    parent[find(idx[i + 2])] = a
  }
  const size = new Map()
  for (let i = 0; i < idx.length; i += 3) {
    const r = find(idx[i])
    size.set(r, (size.get(r) ?? 0) + 1)
  }
  const best = [...size.entries()].sort((a, b) => b[1] - a[1])[0][0]
  const out = []
  for (let i = 0; i < idx.length; i += 3) if (find(idx[i]) === best) out.push(idx[i], idx[i + 1], idx[i + 2])
  return Uint32Array.from(out)
}

function compact(p, idx, ...extra) {
  const map = new Int32Array(p.length / 3).fill(-1)
  let n = 0
  const out = new Uint32Array(idx.length)
  for (let i = 0; i < idx.length; i++) {
    if (map[idx[i]] < 0) map[idx[i]] = n++
    out[i] = map[idx[i]]
  }
  const pick = (src) => {
    const dst = new Float32Array(n * 3)
    for (let i = 0; i < map.length; i++) {
      if (map[i] < 0) continue
      dst.set(src.subarray(i * 3, i * 3 + 3), map[i] * 3)
    }
    return dst
  }
  return { positions: pick(p), indices: out, extra: extra.map(pick), map }
}

function vertexNormals(p, idx) {
  const n = new Float32Array(p.length)
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3]
    const ux = p[b] - p[a]
    const uy = p[b + 1] - p[a + 1]
    const uz = p[b + 2] - p[a + 2]
    const vx = p[c] - p[a]
    const vy = p[c + 1] - p[a + 1]
    const vz = p[c + 2] - p[a + 2]
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    for (const v of [a, b, c]) {
      n[v] += nx
      n[v + 1] += ny
      n[v + 2] += nz
    }
  }
  return normalise(n)
}

function normalise(n) {
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1
    n[i] /= l
    n[i + 1] /= l
    n[i + 2] /= l
  }
  return n
}

/** Laplacian blur over the mesh: what the light "sees" once it has scattered through stone. */
function blurNormals(n, idx, passes) {
  let src = Float32Array.from(n)
  for (let pass = 0; pass < passes; pass++) {
    const dst = Float32Array.from(src)
    for (let i = 0; i < idx.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = idx[i + k] * 3
        const b = idx[i + ((k + 1) % 3)] * 3
        for (let c = 0; c < 3; c++) {
          dst[a + c] += src[b + c]
          dst[b + c] += src[a + c]
        }
      }
    }
    src = normalise(dst)
  }
  return src
}

async function build(target, P, N, I, simplifier, encoder) {
  const weights = [0.35, 0.35, 0.35]
  const [surface, error] = simplifier.simplifyWithAttributes(I, P, 3, N, 3, weights, null, target.triangles * 3, 0.02, [])
  const packed = compact(P, surface, N)
  let positions = packed.positions
  let normals = packed.extra[0]
  let indices = packed.indices

  // Order for the GPU and for compression.
  const [remap, unique] = encoder.reorderMesh(indices, true, true)
  const reorder = (src) => {
    const dst = new Float32Array(unique * 3)
    for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) dst.set(src.subarray(i * 3, i * 3 + 3), remap[i] * 3)
    return dst
  }
  positions = reorder(positions)
  normals = reorder(normals)

  // Simplification only ever drops vertices, so points and cage stay on the marble.
  const [points] = simplifier.simplify(indices, positions, 3, target.points * 3, 0.2, ['Regularize'])
  const [cage] = simplifier.simplify(points, positions, 3, target.cage * 3, 0.3, ['Regularize'])
  const smooth = blurNormals(normals, indices, target.triangles > 100_000 ? 9 : 4)
  const bake = await occlusion(positions, normals, indices, target.rays)

  const glb = encodeGlb({ positions, normals, smooth, bake, indices, points, cage, encoder })
  await mkdir(OUT, { recursive: true })
  await writeFile(path.join(OUT, target.file), glb)
  console.log(
    `${target.file.padEnd(16)} ${(indices.length / 3) | 0} triangles, ${unique} vertices, points ${new Set(points).size}, cage ${new Set(cage).size} vertices, error ${error.toFixed(5)}, ${(glb.length / 1024) | 0} KB`,
  )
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
      const from = i * chunk
      const to = Math.min(count, from + chunk)
      return new Promise((resolve, reject) => {
        const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { ...data, from, to } })
        worker.once('message', resolve)
        worker.once('error', reject)
      })
    }),
  )
  const out = new Uint8Array(count * 2)
  parts.forEach((part, i) => out.set(part, i * chunk * 2))
  return out
}

/* ------------------------------------------------------------------ GLB writer */

function encodeGlb({ positions, normals, smooth, bake, indices, points, cage, encoder }) {
  const count = positions.length / 3
  const reach = positions.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

  const pos = new Int16Array(count * 4)
  const col = new Uint8Array(count * 4)
  const nrm = new Float32Array(count * 4)
  const smo = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      pos[i * 4 + k] = Math.round((positions[i * 3 + k] / reach) * 32767)
      nrm[i * 4 + k] = normals[i * 3 + k]
      smo[i * 4 + k] = smooth[i * 3 + k]
    }
    col[i * 4] = bake[i * 2]
    col[i * 4 + 1] = bake[i * 2 + 1]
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

  const aPos = add(pos, count, 8, 'ATTRIBUTES', null, { componentType: 5122, normalized: true, type: 'VEC3', min: r.map((v) => v[0]), max: r.map((v) => v[1]) })
  const aNrm = add(encoder.encodeFilterOct(nrm, count, 8, 12), count, 8, 'ATTRIBUTES', 'OCTAHEDRAL', { componentType: 5122, normalized: true, type: 'VEC3' })
  const aSmo = add(encoder.encodeFilterOct(smo, count, 4, 8), count, 4, 'ATTRIBUTES', 'OCTAHEDRAL', { componentType: 5120, normalized: true, type: 'VEC3' })
  const aBake = add(col, count, 4, 'ATTRIBUTES', null, { componentType: 5121, normalized: true, type: 'VEC4' })
  const iSurface = add(Uint32Array.from(indices), indices.length, 4, 'TRIANGLES', null, { componentType: 5125, type: 'SCALAR' })
  const iPoints = add(Uint32Array.from(points), points.length, 4, 'TRIANGLES', null, { componentType: 5125, type: 'SCALAR' })
  const iCage = add(Uint32Array.from(cage), cage.length, 4, 'TRIANGLES', null, { componentType: 5125, type: 'SCALAR' })

  const attributes = { POSITION: aPos, NORMAL: aNrm, _SMOOTH: aSmo, _BAKE: aBake }
  const json = {
    asset: { version: '2.0', generator: 'scripts/build-model.mjs' },
    extensionsUsed: ['KHR_mesh_quantization', 'EXT_meshopt_compression'],
    extensionsRequired: ['KHR_mesh_quantization', 'EXT_meshopt_compression'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'head', mesh: 0, scale: [reach, reach, reach] }],
    meshes: [
      {
        name: 'head',
        primitives: [
          { attributes, indices: iSurface, mode: 4 },
          { attributes, indices: iPoints, mode: 4 },
          { attributes, indices: iCage, mode: 4 },
        ],
      },
    ],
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
