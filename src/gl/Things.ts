import * as THREE from 'three'
import atlas from '@/content/things.json'
import { cameraDistance, head, headUnit, LINKS, type HeadState } from '@/engine/head'
import { clamp, lerp, seeded, smooth } from '@/engine/math'
import { hand } from '@/engine/pointer'
import { pageSeat, words } from '@/engine/roles'
import { viewport } from '@/engine/viewport'
import { arrange, KINDS, type Kind, type Seat } from './collection'
import { WALL } from './shaders/chunks'
import { thingsCastFragment, thingsCastVertex, thingsFragment, thingsVertex } from './shaders/things'

/** How far a thing on the wall stands out from it. */
const RAISED = 0.055
/** How gently a flight is held below the links of the header. */
const SOFT = 0.4
/** How far the hand reaches, in head units, and how hard it pushes. */
const REACH = 0.5
const PUSH = 34
const FLING = 9
/** Every thing hangs on a spring that brings it back to its place without swinging for long. */
const SPRING = 58
const DRAG = 10.5

interface Thing {
  kind: number
  /** Its seat on his head. Some have none: they only come out for the collection. */
  seat: Seat | null
  point: THREE.Vector3
  normal: THREE.Vector3
  /** Its place on the wall in pixels. Those without one fly off and are gone. */
  slot: { x: number; y: number; size: number } | null
  seeds: [number, number, number, number]
  depart: number
  arrive: number
}

const wave = (progress: number, front: number, spread: number) => smooth(clamp((progress * (1 + spread) - front) / spread))

/** What the bust is made of between marble and drawing. Moves on the processor, there are only a few hundred of them. */
export class Things {
  readonly mesh: THREE.Mesh
  readonly shadow: THREE.Mesh

  private readonly geometry = new THREE.InstancedBufferGeometry()
  private readonly materials: THREE.ShaderMaterial[]
  private things: Thing[] = []
  private readonly rows: { place: Float32Array; turn: Float32Array; face: Float32Array; mood: Float32Array }
  private readonly sorted: { place: Float32Array; turn: Float32Array; face: Float32Array; mood: Float32Array }
  /** Where the hand has pushed each of them: offset and speed, sideways, up and around. */
  private readonly loose: Float32Array
  private readonly rotation = new THREE.Matrix4()
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ')
  /** Where each of them would be without the hand: x, y, and how much larger it looks for being near. */
  private readonly rest: Float32Array
  private last = { x: 0, y: 0, near: 0 }
  private asleep = false
  private waited = 0
  private readonly capacity: number

  constructor(
    private readonly seats: Seat[],
    light: Record<string, THREE.IUniform>,
    picture: THREE.Texture,
  ) {
    // The collection on the wall may need more of a kind than he has on his head.
    this.capacity = seats.length + 160
    const cells = KINDS.map((kind) => {
      const { x, y, w, h } = atlas.cells[kind]
      return new THREE.Vector4(x, y, w, h)
    })
    const uniforms = { ...light, uAtlas: { value: picture }, uCells: { value: cells }, uRoom: { value: atlas.room } }
    const look = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: thingsVertex(cells.length),
      fragmentShader: thingsFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms,
    })
    const cast = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: thingsCastVertex(cells.length),
      fragmentShader: thingsCastFragment,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      uniforms,
    })
    this.materials = [look, cast]

    const g = this.geometry
    const quad = [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5]
    const corners = [0, 1].flatMap((z) => [0, 1, 2, 3].flatMap((i) => [quad[i * 2], quad[i * 2 + 1], z]))
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 3))
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
    const fresh = () => ({ place: new Float32Array(this.capacity * 4), turn: new Float32Array(this.capacity * 4), face: new Float32Array(this.capacity * 4), mood: new Float32Array(this.capacity * 2) })
    this.rows = fresh()
    this.sorted = fresh()
    this.loose = new Float32Array(this.capacity * 6)
    this.rest = new Float32Array(this.capacity * 3)
    for (const [name, key, size] of [['aPlace', 'place', 4], ['aTurn', 'turn', 4], ['aFace', 'face', 4], ['aMood', 'mood', 2]] as const) {
      g.setAttribute(name, new THREE.InstancedBufferAttribute(this.sorted[key], size).setUsage(THREE.DynamicDrawUsage))
    }
    this.mesh = new THREE.Mesh(g, look)
    this.shadow = new THREE.Mesh(g, cast)
    this.mesh.frustumCulled = this.shadow.frustumCulled = false
    this.layout()
  }

  /** Finds a place on the wall for as many as the window has room for. */
  layout() {
    const { w, h, mobile } = viewport
    const { slots, seat } = arrange(w, h, mobile, words, h - viewport.sill)
    Object.assign(pageSeat, seat)

    const random = seeded(41)
    const waiting = new Map<Kind, Thing[]>()
    this.things = this.seats.map((s) => {
      const thing: Thing = { kind: KINDS.indexOf(s.kind), seat: s, point: s.point, normal: s.normal, slot: null, seeds: [random(), random(), random(), random()], depart: 0, arrive: 0 }
      thing.depart = s.front * 0.8 + thing.seeds[0] * 0.2
      thing.arrive = clamp(1 - s.front * 0.7 - thing.seeds[0] * 0.3)
      waiting.set(s.kind, [...(waiting.get(s.kind) ?? []), thing])
      return thing
    })
    for (const slot of slots) {
      const own = waiting.get(slot.kind)?.shift()
      if (own) {
        own.slot = slot
        continue
      }
      if (this.things.length >= this.capacity) break
      // Not enough of this kind on his head: one more was hidden behind the others.
      const from = this.seats[Math.floor(random() * this.seats.length)]
      const seeds: Thing['seeds'] = [random(), random(), random(), random()]
      this.things.push({ kind: KINDS.indexOf(slot.kind), seat: null, point: from.point, normal: from.normal, slot, seeds, depart: from.front * 0.8 + seeds[0] * 0.2, arrive: seeds[1] * 0.6 })
    }
  }

  /** The hand of the visitor. Returns false once everything hangs still. `moved` says that the head itself has moved. */
  push(dt: number, moved: boolean) {
    const s = head
    const unit = headUnit()
    const { last, loose, rest } = this
    const x = hand.x * viewport.w
    const y = hand.y * viewport.h
    const still = x === last.x && y === last.y && Math.abs(hand.near - last.near) < 0.001
    if (still && !moved && this.asleep) return false
    // What hangs right under a hand that has stopped would slide around it for a long time. It gets heavier until it stops.
    this.waited = still && !moved ? this.waited + dt : 0
    const drag = DRAG * (1 + Math.max(0, this.waited - 0.9) * 9)
    const swing = { x: 0, y: 0 }
    if (dt > 0) {
      swing.x = clamp((x - last.x) / unit / dt, -7, 7)
      swing.y = clamp(-(y - last.y) / unit / dt, -7, 7)
    }
    this.last = { x, y, near: hand.near }
    const hx = (x - s.x * viewport.w) / unit
    const hy = -(y - s.y * viewport.h) / unit
    const touching = hand.near > 0.004 && s.things > 0.01
    const steps = Math.max(1, Math.ceil(dt / 0.009))
    const t = dt / steps
    let busy = false
    for (let i = 0; i < this.things.length; i++) {
      const o = i * 6
      // Seen from where the visitor is: what stands nearer moves further on the screen.
      const k = rest[i * 3 + 2]
      const [bx, by] = [rest[i * 3] * k - hx, rest[i * 3 + 1] * k - hy]
      const reached = touching && Math.hypot(bx + loose[o] * k, by + loose[o + 1] * k) < REACH
      if (!reached && !loose[o] && !loose[o + 1] && !loose[o + 2] && !loose[o + 3] && !loose[o + 4] && !loose[o + 5]) continue
      for (let n = 0; n < steps; n++) {
        let [fx, fy, spin] = [0, 0, 0]
        const dx = bx + loose[o] * k
        const dy = by + loose[o + 1] * k
        const d = Math.hypot(dx, dy)
        if (touching && d < REACH) {
          const near = (1 - d / REACH) ** 2 * hand.near
          const [nx, ny] = d > 0.001 ? [dx / d, dy / d] : [0, 1]
          fx = (nx * PUSH + swing.x * FLING) * near
          fy = (ny * PUSH + swing.y * FLING) * near
          spin = (nx * swing.y - ny * swing.x) * near * 16
        }
        loose[o + 2] += (fx - SPRING * loose[o] - drag * loose[o + 2]) * t
        loose[o + 3] += (fy - SPRING * loose[o + 1] - drag * loose[o + 3]) * t
        loose[o] += loose[o + 2] * t
        loose[o + 1] += loose[o + 3] * t
        loose[o + 5] += (spin - 40 * loose[o + 4] - 8 * loose[o + 5]) * t
        loose[o + 4] += loose[o + 5] * t
      }
      if (Math.abs(loose[o + 2]) + Math.abs(loose[o + 3]) + Math.abs(loose[o + 5]) * 0.3 > 0.012) busy = true
      else if (!reached && Math.abs(loose[o]) + Math.abs(loose[o + 1]) + Math.abs(loose[o + 4]) < 0.003) loose.fill(0, o, o + 6)
    }
    this.asleep = still && !busy
    return busy
  }

  /** Puts every thing where it is at this moment of the story. */
  place(s: HeadState) {
    const { w, h, mobile } = viewport
    const unit = headUnit()
    const distance = cameraDistance(s.h)
    const onWall = (unit * distance) / (distance - WALL - RAISED)
    const way = s.settle > 0 ? -1 : 1
    const ceiling = (s.y * h - LINKS - 6) / unit
    this.rotation.makeRotationFromEuler(this.euler.set(s.pitch, s.yaw, s.roll, 'YXZ'))
    const m = this.rotation.elements
    const { place, turn, face, mood } = this.rows
    const broken = s.breakup >= 1 ? 2 : s.breakup * 1.04 - 0.02
    const order: number[] = []
    this.things.forEach((thing, i) => {
      const { point: p, normal: n, seat, slot, seeds } = thing
      const k = wave(s.leave, thing.depart, 0.55) * (1 - wave(s.settle, thing.arrive, 0.55))
      const air = Math.sin(Math.PI * k)
      const there = seat ? smooth(clamp((broken - seat.front + 0.012) / 0.045)) : k > 0 ? 1 : 0
      const small = smooth(clamp((s.shrink * 1.5 - seeds[1] * 0.5) / 1))
      let size = lerp(seat ? seat.size * (0.55 + 0.45 * there) : 0, slot ? slot.size / onWall : 0, slot ? k : smooth(clamp((k - 0.25) / 0.75))) * (1 - small)
      size *= 1 + air * 0.12
      const o = i * 6
      const pushed = Math.hypot(this.loose[o], this.loose[o + 1])
      const [nx, ny, nz] = [m[0] * n.x + m[4] * n.y + m[8] * n.z, m[1] * n.x + m[5] * n.y + m[9] * n.z, m[2] * n.x + m[6] * n.y + m[10] * n.z]
      const lift = 0.02
      let x = m[0] * p.x + m[4] * p.y + m[8] * p.z + nx * lift
      let y = m[1] * p.x + m[5] * p.y + m[9] * p.z + ny * lift
      let z = m[2] * p.x + m[6] * p.y + m[10] * p.z + nz * lift + (seat?.over ?? 0)
      if (slot) {
        x = lerp(x, (slot.x - s.x * w) / onWall, k)
        y = lerp(y, (s.y * h - slot.y) / onWall, k)
        // Whoever has to get past the words goes over or under them.
        const past = mobile ? 0 : clamp((words.right - slot.x) / 260)
        y += air * past * (slot.y < (words.top + words.bottom) / 2 ? 0.95 : -0.8)
        z = lerp(z, WALL + RAISED, k)
      } else {
        // No place on the wall: away from the words, over the edge of the screen.
        x += k * (0.35 + seeds[2] * 1.3)
        y += k * (seeds[0] - 0.45) * 3.4
        z += k * nz * 0.6
      }
      // Up and away in a wide turn, some of them close to the visitor.
      const angle = seeds[0] * Math.PI * 2 + way * k * 2.4
      const wide = 0.16 + 0.42 * seeds[1]
      x += air * Math.cos(angle) * wide
      y += air * (Math.sin(angle) * wide * 0.8 + 0.1)
      z += air * (0.3 + 1.15 * seeds[3] * seeds[3])
      // Nobody flies through the links of the header. They slow down below them, as under a ceiling.
      const over = y - (ceiling * (1 - z / distance) - size * 0.5 - SOFT)
      if (over > 0) y -= (over - SOFT * (1 - Math.exp(-over / SOFT))) * Math.min(1, air * 4)
      this.rest.set([x, y, distance / (distance - z)], i * 3)
      x += this.loose[o]
      y += this.loose[o + 1]
      z += Math.min(0.3, pushed * 0.45)
      const angleHere = (seat?.turn ?? 0) * (1 - k) + air * (seeds[2] - 0.5) * 4.4 * way + this.loose[o + 4]
      const alpha = Math.min(1, there * 2.5) * s.things
      place.set([x, y, z, size], i * 4)
      turn.set([Math.cos(angleHere), Math.sin(angleHere), (thing.kind + 1) * (seat?.flip && k < 0.5 ? -1 : 1), alpha], i * 4)
      face.set([nx, ny, nz, seat?.open ?? 1], i * 4)
      mood.set([k, air], i * 2)
      if (alpha > 0.004 && size > 0.002) order.push(i)
    })

    // From the back to the front, or a near one could not cover a far one.
    order.sort((a, b) => place[a * 4 + 2] - place[b * 4 + 2])
    order.forEach((from, to) => {
      for (const key of ['place', 'turn', 'face'] as const) for (let c = 0; c < 4; c++) this.sorted[key][to * 4 + c] = this.rows[key][from * 4 + c]
      for (let c = 0; c < 2; c++) this.sorted.mood[to * 2 + c] = mood[from * 2 + c]
    })
    this.geometry.instanceCount = order.length
    for (const name of ['aPlace', 'aTurn', 'aFace', 'aMood']) this.geometry.getAttribute(name).needsUpdate = true
  }

  dispose() {
    this.geometry.dispose()
    for (const material of this.materials) material.dispose()
  }
}
