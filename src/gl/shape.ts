import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer'
import { breathe } from '@/engine/breathe'
import { PEN } from '@/engine/roles'
import { seatThings, type Seat } from './collection'
import type { Quality } from './quality'

/** What David is made of in his three states: stone, things that sit on it, and lines between its vertices. */
export interface Shape {
  surface: THREE.BufferGeometry
  /** The same stone in an eighth of the triangles. */
  sketch: Uint32Array
  seats: Seat[]
  cage: THREE.InstancedBufferGeometry
}

export interface Parts {
  surface: THREE.BufferGeometry
  points: Uint32Array
  cage: Uint32Array
}

export async function loadHead(quality: Quality, progress: (share: number) => void): Promise<Parts> {
  const response = await fetch(quality.model)
  if (!response.ok || !response.body) throw new Error(`Could not load ${quality.model}`)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.length
    progress(Math.min(1, received / quality.bytes))
  }
  progress(1)
  const buffer = await new Blob(chunks as BlobPart[]).arrayBuffer()
  await MeshoptDecoder.ready
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, '')
  await breathe()
  const meshes: THREE.Mesh[] = []
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh)
  })
  const source = meshes[0].geometry
  const scale = meshes[0].matrixWorld.getMaxScaleOnAxis()
  const packed = source.getAttribute('position')
  const positions = new Float32Array(packed.count * 3)
  for (let i = 0; i < packed.count; i++) {
    positions[i * 3] = packed.getX(i) * scale
    positions[i * 3 + 1] = packed.getY(i) * scale
    positions[i * 3 + 2] = packed.getZ(i) * scale
  }
  const surface = new THREE.BufferGeometry()
  surface.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  surface.setAttribute('normal', source.getAttribute('normal'))
  // Any other model works too: it just goes without scattering and baked shade.
  surface.setAttribute('aSmooth', source.getAttribute('_smooth') ?? source.getAttribute('normal'))
  const bake = source.getAttribute('_bake')
  surface.setAttribute('aBake', bake ?? new THREE.BufferAttribute(new Uint8Array(packed.count * 4).fill(255).map((v, i) => (i % 4 === 1 ? 0 : v)), 4, true))
  surface.setIndex(source.index)
  const indexOf = (mesh?: THREE.Mesh) => Uint32Array.from((mesh ?? meshes[0]).geometry.index!.array)
  return { surface, points: indexOf(meshes[1]), cage: indexOf(meshes[2] ?? meshes[1]) }
}

/** Needs the surface with its baked spots. Works in small steps, so the page stays awake. */
export async function buildShape(parts: Parts, things: number): Promise<Shape> {
  const seats = seatThings(parts, things)
  await breathe()
  const cage = buildCage(parts)
  await breathe()
  return { surface: parts.surface, sketch: parts.points, seats, cage }
}

function buildCage({ surface, cage }: Parts) {
  const position = surface.getAttribute('position')
  const normal = surface.getAttribute('normal')
  const front = surface.getAttribute('aFront')
  const seen = new Set<number>()
  const edges: number[] = []
  const total = position.count
  for (let i = 0; i < cage.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = Math.min(cage[i + k], cage[i + ((k + 1) % 3)])
      const b = Math.max(cage[i + k], cage[i + ((k + 1) % 3)])
      const key = a * total + b
      if (seen.has(key)) continue
      seen.add(key)
      edges.push(a, b)
    }
  }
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
