import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer'
import { breathe } from '@/engine/breathe'
import { PEN } from '@/engine/roles'
import { seatThings, type Seat } from './collection'
import type { Quality } from './quality'

/** What he is made of in his three states: stone, things that sit on it, and lines between its vertices. */
export interface Shape {
  surface: THREE.BufferGeometry
  /** The same stone in the faces the artist drew: a quarter of the triangles where the surface is rounded. */
  sketch: Uint32Array
  seats: Seat[]
  cage: THREE.InstancedBufferGeometry
}

/** The pictures of the stone, see scripts/build-model.mjs. */
export interface Maps {
  color: ImageBitmap
  surface: ImageBitmap
  detail: ImageBitmap
}

export interface Parts {
  surface: THREE.BufferGeometry
  sketch: Uint32Array
  /** The edges of the artist's faces, two vertices each. */
  edges: Uint32Array
}

export async function loadHead(quality: Quality, progress: (share: number) => void): Promise<Parts & { maps: Maps }> {
  let received = 0
  const get = async (url: string) => {
    const response = await fetch(url)
    if (!response.ok || !response.body) throw new Error(`Could not load ${url}`)
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      received += value.length
      progress(Math.min(1, received / quality.bytes))
    }
    return new Blob(chunks as BlobPart[], { type: response.headers.get('content-type') ?? '' })
  }
  // Unpacked beside the page and not in it, or the page would stand still for a moment.
  const picture = async (url: string) => createImageBitmap(await get(url), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const [model, color, stone, detail] = await Promise.all([
    get(quality.model).then((blob) => blob.arrayBuffer()),
    picture(quality.maps.color),
    picture(quality.maps.surface),
    picture(quality.maps.detail),
  ])
  progress(1)
  await MeshoptDecoder.ready
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(model, '')
  await breathe()
  let mesh!: THREE.Mesh
  let lines!: THREE.LineSegments
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh
    else if ((o as THREE.LineSegments).isLineSegments) lines = o as THREE.LineSegments
  })
  const source = mesh.geometry
  const scale = mesh.matrixWorld.getMaxScaleOnAxis()
  /** Unpacked to plain numbers, which the rounding and the things need anyway. */
  const plain = (name: string, factor = 1) => {
    const packed = source.getAttribute(name)
    const out = new Float32Array(packed.count * packed.itemSize)
    for (let i = 0; i < packed.count; i++) for (let k = 0; k < packed.itemSize; k++) out[i * packed.itemSize + k] = packed.getComponent(i, k) * factor
    return new THREE.BufferAttribute(out, packed.itemSize)
  }
  const flat = new THREE.BufferGeometry()
  flat.setAttribute('position', plain('position', scale))
  flat.setAttribute('normal', plain('normal'))
  flat.setAttribute('uv', plain('uv'))
  flat.setAttribute('aTangent', plain('tangent'))
  flat.setAttribute('aSmooth', plain('_smooth'))
  flat.setAttribute('aBake', plain('_bake'))
  flat.setIndex(source.index)
  const sketch = Uint32Array.from(source.index!.array)
  const surface = quality.round ? rounded(flat) : flat
  return { surface, sketch, edges: Uint32Array.from(lines.geometry.index!.array), maps: { color, surface: stone, detail } }
}

/**
 * Every face into four, the new points pushed out to where the surface would be if it followed its normals
 * (Phong tessellation). The outline gets round, and the pictures of the stone stay where they were.
 * The vertices there were keep their numbers, so the faces and edges of the artist stay valid.
 */
function rounded(from: THREE.BufferGeometry) {
  const position = from.getAttribute('position').array
  const normal = from.getAttribute('normal').array
  const index = from.index!.array
  const count = from.getAttribute('position').count

  // One point of the stone is two on its picture along a seam. Both have to bend the same way, or the stone tears.
  const first = new Map<string, number>()
  const weld = new Uint32Array(count)
  const bend = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const key = `${position[i * 3]} ${position[i * 3 + 1]} ${position[i * 3 + 2]}`
    weld[i] = first.get(key) ?? i
    if (weld[i] === i) first.set(key, i)
    for (let k = 0; k < 3; k++) bend[weld[i] * 3 + k] += normal[i * 3 + k]
  }
  const unit = (data: ArrayLike<number> & { [i: number]: number }, at: number) => {
    const l = Math.hypot(data[at], data[at + 1], data[at + 2]) || 1
    for (let k = 0; k < 3; k++) data[at + k] /= l
  }
  for (let i = 0; i < count; i++) if (weld[i] === i) unit(bend, i * 3)

  const made = new Map<number, number>()
  const ends: number[] = []
  const middle = (a: number, b: number) => {
    const key = a < b ? a * count + b : b * count + a
    let m = made.get(key)
    if (m === undefined) {
      made.set(key, (m = count + ends.length / 2))
      ends.push(a, b)
    }
    return m
  }
  const faces = new Uint32Array(index.length * 4)
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
    const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)]
    faces.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], i * 4)
  }

  const total = count + ends.length / 2
  const to = new THREE.BufferGeometry()
  for (const [name, { array, itemSize }] of Object.entries(from.attributes)) {
    const data = new Float32Array(total * itemSize)
    data.set(array)
    for (let m = count; m < total; m++) {
      const [a, b] = [ends[(m - count) * 2], ends[(m - count) * 2 + 1]]
      for (let k = 0; k < itemSize; k++) data[m * itemSize + k] = (array[a * itemSize + k] + array[b * itemSize + k]) / 2
      // Directions stay one long. The fourth number of a tangent says which way the picture is turned, both ends agree.
      if (name === 'normal' || name === 'aSmooth' || name === 'aTangent') unit(data, m * itemSize)
    }
    to.setAttribute(name, new THREE.BufferAttribute(data, itemSize))
  }
  const points = to.getAttribute('position').array
  for (let m = count; m < total; m++) {
    const mid = [points[m * 3], points[m * 3 + 1], points[m * 3 + 2]]
    const out = [0, 0, 0]
    for (const end of [ends[(m - count) * 2], ends[(m - count) * 2 + 1]]) {
      const n = weld[end] * 3
      const off = (mid[0] - position[end * 3]) * bend[n] + (mid[1] - position[end * 3 + 1]) * bend[n + 1] + (mid[2] - position[end * 3 + 2]) * bend[n + 2]
      for (let k = 0; k < 3; k++) out[k] += (mid[k] - off * bend[n + k]) / 2
    }
    for (let k = 0; k < 3; k++) points[m * 3 + k] = mid[k] + (out[k] - mid[k]) * 0.75
  }
  to.setIndex(new THREE.BufferAttribute(faces, 1))
  return to
}

/** Needs the surface with its baked spots. Works in small steps, so the page stays awake. */
export async function buildShape(parts: Parts, things: number): Promise<Shape> {
  const seats = seatThings(parts, things)
  await breathe()
  const cage = buildCage(parts)
  await breathe()
  return { surface: parts.surface, sketch: parts.sketch, seats, cage }
}

function buildCage({ surface, edges }: Parts) {
  const position = surface.getAttribute('position')
  const normal = surface.getAttribute('normal')
  const front = surface.getAttribute('aFront')
  const count = edges.length / 2
  const pen = new THREE.Vector3(...PEN)
  const data = { aA: new Float32Array(count * 3), aB: new Float32Array(count * 3), aNa: new Float32Array(count * 3), aNb: new Float32Array(count * 3) }
  const fill = new Float32Array(count)
  const near = (v: number) => (position.getX(v) - pen.x) ** 2 + (position.getY(v) - pen.y) ** 2 + (position.getZ(v) - pen.z) ** 2
  for (let i = 0; i < count; i++) {
    // Strokes start at the end closer to the pen.
    let [a, b] = [edges[i * 2], edges[i * 2 + 1]]
    if (near(b) < near(a)) [a, b] = [b, a]
    data.aA.set([position.getX(a), position.getY(a), position.getZ(a)], i * 3)
    data.aB.set([position.getX(b), position.getY(b), position.getZ(b)], i * 3)
    data.aNa.set([normal.getX(a), normal.getY(a), normal.getZ(a)], i * 3)
    data.aNb.set([normal.getX(b), normal.getY(b), normal.getZ(b)], i * 3)
    fill[i] = (front.getY(a) + front.getY(b)) / 2
  }
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  for (const [name, array] of Object.entries(data)) g.setAttribute(name, new THREE.InstancedBufferAttribute(array, 3))
  g.setAttribute('aFill', new THREE.InstancedBufferAttribute(fill, 1))
  g.instanceCount = count
  return g
}
