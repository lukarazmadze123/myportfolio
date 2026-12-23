import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer'
import { BRIEF } from '@/content/brief'
import { dot } from '@/engine/dot'
import { cameraDistance, FOV, head, project } from '@/engine/head'
import { PEN, pageDrift, pagePeriod } from '@/engine/roles'
import { lerp, seeded } from '@/engine/math'
import { viewport } from '@/engine/viewport'
import { weave } from '@/engine/weave'
import type { Quality } from './quality'
import { cageFragment, cageVertex } from './shaders/cage'
import { lettersFragment, lettersVertex } from './shaders/letters'
import { depthFragment, depthVertex, lampFragment, marbleFragment, marbleVertex } from './shaders/marble'
import { buildAtlas, setPage } from './typesetting'
import { Weave } from './Weave'

const IVORY = new THREE.Color().setRGB(0.937, 0.91, 0.863)
const ORANGE = new THREE.Color().setRGB(1, 0.102, 0.006)

interface Parts {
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

export class Head {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40)

  private readonly pivot = new THREE.Group()
  private readonly lamp = new THREE.PerspectiveCamera(38, 1, 0.6, 9)
  private readonly shadowScene = new THREE.Scene()
  private readonly shadowPivot = new THREE.Group()
  private readonly shadowTarget: THREE.WebGLRenderTarget
  private readonly portraitTarget: THREE.WebGLRenderTarget
  private readonly surface: THREE.Mesh
  /** The same stone in an eighth of the triangles, for passes nobody sees up close. */
  private readonly sketch: THREE.Mesh
  private readonly veil: THREE.Mesh
  private readonly cage: THREE.Mesh
  private readonly letters: THREE.Mesh
  private readonly weave: Weave
  private readonly marble: THREE.ShaderMaterial
  private readonly ink: THREE.ShaderMaterial
  private readonly pen: THREE.ShaderMaterial
  private readonly light: Record<string, THREE.IUniform>
  private readonly eye = { value: new THREE.Vector3() }
  private readonly view = { value: new THREE.Vector2() }
  private readonly fillUniform = { value: 0 }
  private lettersGeometry: THREE.InstancedBufferGeometry
  private chosen: Uint32Array
  private readonly family: string
  private shadowKey = ''
  private lastLook = ''

  constructor(
    private readonly parts: Parts,
    private readonly quality: Quality,
  ) {
    this.family = getComputedStyle(document.documentElement).getPropertyValue('--font-switzer') || 'sans-serif'

    this.shadowTarget = new THREE.WebGLRenderTarget(quality.shadow, quality.shadow, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    const depth = new THREE.DepthTexture(quality.shadow, quality.shadow, THREE.UnsignedIntType)
    depth.compareFunction = THREE.LessEqualCompare
    depth.minFilter = THREE.LinearFilter
    depth.magFilter = THREE.LinearFilter
    this.shadowTarget.depthTexture = depth
    this.portraitTarget = new THREE.WebGLRenderTarget(quality.portrait, quality.portrait, { depthBuffer: true })

    this.light = {
      uKey: { value: new THREE.Vector3() },
      uPower: { value: 1 },
      uFillLight: { value: 0.05 },
      uAim: { value: new THREE.Vector3() },
      uCone: { value: new THREE.Vector2(0.95, 0.85) },
      uShadow: { value: depth },
      uShadowMatrix: { value: new THREE.Matrix4() },
      uShadowTexel: { value: 1 / quality.shadow },
    }

    this.marble = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: marbleVertex,
      fragmentShader: marbleFragment,
      side: THREE.DoubleSide,
      uniforms: {
        ...this.light,
        uEye: this.eye,
        uRimColor: { value: ORANGE },
        uRim: { value: 0 },
        uBreak: { value: 0 },
        uFill: this.fillUniform,
        uExposure: { value: 1.05 },
        uTaps: { value: quality.taps },
      },
    })
    const depthOnly = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: depthVertex, fragmentShader: depthFragment, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })
    const lampView = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: depthVertex, fragmentShader: lampFragment, side: THREE.DoubleSide })

    const plain = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(parts.surface.attributes)) plain.setAttribute(name, attribute)
    plain.setIndex(new THREE.BufferAttribute(parts.points, 1))
    this.sketch = new THREE.Mesh(plain, this.marble)

    this.surface = new THREE.Mesh(parts.surface, this.marble)
    this.veil = new THREE.Mesh(parts.surface, depthOnly)
    this.veil.renderOrder = 0
    this.surface.renderOrder = 1

    const chosen = this.pickPoints()
    this.chosen = chosen
    this.ink = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: lettersVertex,
      fragmentShader: lettersFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        ...this.light,
        uEye: this.eye,
        uView: this.view,
        uAtlas: { value: null },
        uInk: { value: IVORY },
        uPortrait: { value: this.portraitTarget.texture },
        uLampDepth: { value: this.shadowTarget.texture },
        uLeave: { value: 0 },
        uSettle: { value: 0 },
        uShrink: { value: 0 },
        uAlpha: { value: 0 },
        uPageSize: { value: 14 },
        uPageWidth: { value: 1440 },
        uFaceSize: { value: 12 },
        uDrift: { value: 0 },
        uTime: { value: 0 },
        uQuiet: { value: new THREE.Vector4(0.2, 0.6, 0.24, 0.4) },
      },
    })
    this.lettersGeometry = this.buildLetters()
    this.letters = new THREE.Mesh(this.lettersGeometry, this.ink)
    this.letters.frustumCulled = false
    this.letters.renderOrder = 3

    this.pen = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: cageVertex,
      fragmentShader: cageFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        ...this.light,
        uEye: this.eye,
        uView: this.view,
        uInk: { value: IVORY },
        uPen: { value: new THREE.Vector3(...PEN) },
        uGrow: { value: 0 },
        uFill: this.fillUniform,
        uOut: { value: 0 },
        uWidth: { value: 1 },
      },
    })
    this.cage = new THREE.Mesh(this.buildCage(), this.pen)
    this.cage.frustumCulled = false
    this.cage.renderOrder = 2

    this.pivot.rotation.order = 'YXZ'
    this.shadowPivot.rotation.order = 'YXZ'
    this.pivot.add(this.surface, this.sketch, this.veil, this.cage, this.letters)
    this.scene.add(this.pivot)
    this.shadowPivot.add(new THREE.Mesh(parts.surface.index!.count > 300_000 ? plain : parts.surface, lampView))
    this.shadowScene.add(this.shadowPivot)
    this.weave = new Weave(IVORY, this.light, this.shadowTarget.texture)
    this.scene.add(this.weave.mesh)
    this.shadowScene.add(this.weave.caster)
    this.resize()
  }

  /* -------------------------------------------------------------- geometry */

  /** Cage vertices first, then an even selection of the other points. */
  private pickPoints() {
    const nodes = [...new Set(this.parts.cage)]
    const taken = new Set(nodes)
    const rest = [...new Set(this.parts.points)].filter((v) => !taken.has(v))
    const random = seeded(11)
    const shuffle = (list: number[]) => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        ;[list[i], list[j]] = [list[j], list[i]]
      }
      return list
    }
    return Uint32Array.from([...shuffle(nodes), ...shuffle(rest)].slice(0, this.quality.glyphs))
  }

  private buildLetters() {
    const count = this.chosen.length
    const { surface, cage } = this.parts
    const nodes = new Set(cage)
    const position = surface.getAttribute('position')
    const normal = surface.getAttribute('normal')
    const bake = surface.getAttribute('aBake')
    const front = surface.getAttribute('aFront')
    const random = seeded(23)
    const point = new Float32Array(count * 3)
    const normals = new Float32Array(count * 3)
    const ao = new Float32Array(count)
    const seed = new Float32Array(count * 4)
    const node = new Float32Array(count)
    const fronts = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const v = this.chosen[i]
      point.set([position.getX(v), position.getY(v), position.getZ(v)], i * 3)
      normals.set([normal.getX(v), normal.getY(v), normal.getZ(v)], i * 3)
      ao[i] = bake.getX(v)
      fronts[i] = front.getX(v)
      seed.set([random(), random(), random(), random()], i * 4)
      node[i] = nodes.has(v) ? 1 : 0
    }
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    const add = (name: string, array: Float32Array, size: number) => g.setAttribute(name, new THREE.InstancedBufferAttribute(array, size))
    add('aPoint', point, 3)
    add('aNormal', normals, 3)
    add('aAo', ao, 1)
    add('aSeed', seed, 4)
    add('aNode', node, 1)
    add('aFront', fronts, 1)
    add('aSlot', new Float32Array(count * 2), 2)
    add('aRow', new Float32Array(count), 1)
    add('aUv', new Float32Array(count * 4), 4)
    add('aBox', new Float32Array(count * 4), 4)
    g.instanceCount = count
    return g
  }

  /** Gives every letter its place on the page. The head unrolls: height becomes line, angle becomes column. */
  private typeset() {
    const text = BRIEF.join(' ')
    const { canvas, glyphs } = buildAtlas(text, this.family)
    const atlas = new THREE.CanvasTexture(canvas)
    atlas.colorSpace = THREE.NoColorSpace
    atlas.anisotropy = 4
    ;(this.ink.uniforms.uAtlas.value as THREE.Texture | null)?.dispose()
    this.ink.uniforms.uAtlas.value = atlas

    const count = this.chosen.length
    const page = setPage(BRIEF, this.family, viewport.w, viewport.h, count)
    this.ink.uniforms.uPageSize.value = page.size
    this.ink.uniforms.uPageWidth.value = page.width

    const point = this.lettersGeometry.getAttribute('aPoint')
    const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => point.getY(b) - point.getY(a))
    const slot = this.lettersGeometry.getAttribute('aSlot') as THREE.InstancedBufferAttribute
    const row = this.lettersGeometry.getAttribute('aRow') as THREE.InstancedBufferAttribute
    const uv = this.lettersGeometry.getAttribute('aUv') as THREE.InstancedBufferAttribute
    const box = this.lettersGeometry.getAttribute('aBox') as THREE.InstancedBufferAttribute
    const spare = [...glyphs.keys()].filter((c) => /[a-z]/.test(c))

    let from = 0
    for (let s = 0; s < page.slots.length; ) {
      let e = s
      while (e < page.slots.length && page.slots[e].row === page.slots[s].row) e++
      const to = Math.round((e / page.slots.length) * count)
      const band = order.slice(from, to).sort((a, b) => Math.atan2(point.getX(a), point.getZ(a)) - Math.atan2(point.getX(b), point.getZ(b)))
      const need = e - s
      for (let i = 0; i < band.length; i++) {
        const id = band[i]
        // Spread the spare letters evenly through the band; they fade before the page is set.
        const position = Math.floor((i * need) / band.length)
        const first = i === 0 || Math.floor(((i - 1) * need) / band.length) !== position
        const target = first ? page.slots[s + position] : null
        const glyph = glyphs.get(target?.char ?? spare[id % spare.length])!
        if (target) slot.setXY(id, target.x, target.y)
        else slot.setXY(id, -1, page.slots[s].y)
        row.setX(id, page.slots[s].row)
        uv.setXYZW(id, ...glyph.uv)
        box.setXYZW(id, ...glyph.box)
      }
      from = to
      s = e
    }
    for (const a of [slot, row, uv, box]) a.needsUpdate = true

    // One full stop near his face is not printed: the dot will stand in for it.
    const wanted = { x: viewport.w * (viewport.mobile ? 0.62 : 0.70), y: viewport.h * (viewport.mobile ? 0.3 : 0.42) }
    const margin = (page.width - viewport.w) / 2
    let best = Infinity
    for (const s of page.slots) {
      if (s.char !== '.') continue
      const d = Math.hypot(s.x - margin - wanted.x, (s.y - wanted.y) * 2)
      if (d >= best) continue
      best = d
      Object.assign(pagePeriod, { x: s.x, y: s.y, row: s.row, size: page.size, width: page.width })
    }
    for (let id = 0; id < count; id++) {
      if (Math.abs(slot.getX(id) - pagePeriod.x) < 0.5 && row.getX(id) === pagePeriod.row) slot.setX(id, -1)
    }
  }

  private buildCage() {
    const { surface, cage } = this.parts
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

  /* -------------------------------------------------------------- frame */

  resize() {
    this.view.value.set(viewport.w, viewport.h)
    this.camera.aspect = viewport.w / viewport.h
    this.typeset()
    this.shadowKey = this.lastLook = ''
  }

  /** Draws one hidden frame with everything switched on, so the GPU has seen it all once. */
  warm(gl: THREE.WebGLRenderer) {
    const keep = { ...head }
    Object.assign(head, { glyphs: 1, leave: 0.5, cage: 0.5, key: 1 })
    this.render(gl, 0, true)
    Object.assign(head, keep)
    this.shadowKey = this.lastLook = ''
    gl.setRenderTarget(null)
    gl.clear()
  }

  get visible() {
    return head.key > 0.002 || head.glyphs > 0.002 || head.cage > 0.002
  }

  render(gl: THREE.WebGLRenderer, time: number, again = false) {
    const { w, h } = viewport
    const s = head

    this.weave.update(gl.getPixelRatio())
    // Letters in the air never stand still. Everything else only moves when the visitor does.
    const flying = s.glyphs > 0.002 && ((s.leave > 0 && s.leave < 1) || (s.settle > 0 && s.settle < 1))
    const look = [w, h, gl.getPixelRatio(), this.weave.stamp, flying ? time : '', s.lamp > 0 ? `${dot.pose.x} ${dot.pose.y}` : '', ...Object.values(s)].join()
    if (look === this.lastLook && !again) return
    this.lastLook = look

    this.pivot.rotation.set(s.pitch, s.yaw, s.roll)
    this.shadowPivot.rotation.copy(this.pivot.rotation)

    // Lens shift: the head is always seen straight on, wherever it stands on the page.
    const distance = cameraDistance(s.h)
    this.camera.position.set(0, 0, distance)
    this.camera.setViewOffset(w, h, (0.5 - s.x) * w, (0.5 - s.y) * h, w, h)
    this.camera.updateMatrixWorld()
    this.eye.value.copy(this.camera.position)

    this.aimLamp()

    const marbleShown = s.breakup < 1 || s.fill > 0
    const lettersShown = s.glyphs > 0.002
    const pageShown = lettersShown && s.leave > 0 && s.settle < 1
    const cageShown = s.cage > 0.001 && s.cageOut < 1

    const u = this.marble.uniforms
    u.uRim.value = s.rim
    u.uBreak.value = s.breakup
    this.fillUniform.value = s.fill
    this.light.uPower.value = s.key
    this.light.uFillLight.value = s.fillLight

    const key = [this.weave.stamp, s.yaw, s.pitch, s.cone, s.ax, s.ay, s.az, ...(this.light.uKey.value as THREE.Vector3).toArray()].map((v) => (typeof v === 'number' ? v.toFixed(4) : v)).join()
    if (key !== this.shadowKey) {
      this.shadowKey = key
      gl.setRenderTarget(this.shadowTarget)
      gl.setClearColor(0xffffff, 1)
      gl.clear(true, true, false)
      gl.setClearColor(0x000000, 0)
      gl.render(this.shadowScene, this.lamp)
    }

    if (pageShown) {
      // A small, whole David, only to give the page its light and dark.
      const [b, f] = [u.uBreak.value, u.uFill.value]
      u.uBreak.value = 0
      u.uFill.value = 1
      this.letters.visible = this.cage.visible = this.veil.visible = this.weave.mesh.visible = this.surface.visible = false
      this.sketch.visible = true
      gl.setRenderTarget(this.portraitTarget)
      gl.clear(true, true, false)
      gl.render(this.scene, this.camera)
      u.uBreak.value = b
      u.uFill.value = f
    }

    this.sketch.visible = false
    this.surface.visible = marbleShown && s.key > 0.002
    this.veil.visible = cageShown && s.fill < 1
    this.cage.visible = cageShown
    this.letters.visible = lettersShown

    if (lettersShown) {
      const i = this.ink.uniforms
      i.uLeave.value = s.leave
      i.uSettle.value = s.settle
      i.uShrink.value = s.shrink
      i.uAlpha.value = s.glyphs
      i.uTime.value = time
      i.uDrift.value = pageDrift()
      i.uFaceSize.value = Math.max(viewport.mobile ? 8.5 : 10.5, s.h * h * 0.0105)
      if (viewport.mobile) (i.uQuiet.value as THREE.Vector4).set(0.5, 0.86, 0.7, 0.24)
      else (i.uQuiet.value as THREE.Vector4).set(0.16, 0.6, 0.24, 0.5)
    }
    if (cageShown) {
      const p = this.pen.uniforms
      p.uGrow.value = s.cage
      p.uOut.value = s.cageOut
      p.uWidth.value = viewport.mobile ? 0.8 : 0.95
    }

    gl.setRenderTarget(null)
    gl.clear(true, true, false)
    gl.render(this.scene, this.camera)
    weave.drawn = true
  }

  /** The lamp is the dot itself in the marble scene, and a studio light before that. */
  private aimLamp() {
    const s = head
    const k = s.lamp
    const position = this.light.uKey.value as THREE.Vector3
    position.set(s.lx, s.ly, s.lz)
    if (k > 0) {
      const centre = project(0, 0, 0, false)
      const unit = s.h * viewport.h * 0.5
      position.x = lerp(position.x, (dot.pose.x - centre.x) / unit, k)
      position.y = lerp(position.y, -(dot.pose.y - centre.y) / unit, k)
      position.z = lerp(position.z, 1.25, k)
    }
    const aim = this.light.uAim.value as THREE.Vector3
    aim.set(s.ax, s.ay, s.az)
    const half = (s.cone * Math.PI) / 180
    ;(this.light.uCone.value as THREE.Vector2).set(Math.cos(half * 0.3), Math.cos(half * 1.3))
    this.lamp.fov = Math.min(80, s.cone * 2.6 + 4)
    this.lamp.updateProjectionMatrix()
    this.lamp.position.copy(position)
    this.lamp.lookAt(aim)
    this.lamp.updateMatrixWorld()
    ;(this.light.uShadowMatrix.value as THREE.Matrix4).multiplyMatrices(this.lamp.projectionMatrix, this.lamp.matrixWorldInverse)
  }

  dispose() {
    this.shadowTarget.dispose()
    this.portraitTarget.dispose()
    this.parts.surface.dispose()
    this.sketch.geometry.dispose()
    this.lettersGeometry.dispose()
    this.weave.dispose()
    this.cage.geometry.dispose()
    this.marble.dispose()
    this.ink.dispose()
    this.pen.dispose()
  }
}

