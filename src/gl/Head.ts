import * as THREE from 'three'
import { BRIEF } from '@/content/brief'
import { dot } from '@/engine/dot'
import { cameraDistance, head, project } from '@/engine/head'
import { pageDrift, pagePeriod } from '@/engine/roles'
import { lerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'
import { weave } from '@/engine/weave'
import type { Shape } from './shape'
import type { Studio } from './Studio'
import { buildAtlas, setPage } from './typesetting'

/** David, as stone, as letters and as wires, and how the light falls on him. */
export class Head {
  readonly scene = new THREE.Scene()

  private readonly pivot = new THREE.Group()
  private readonly shadowScene = new THREE.Scene()
  private readonly shadowPivot = new THREE.Group()
  private readonly surface: THREE.Mesh
  /** The same stone in an eighth of the triangles, for passes nobody sees up close. */
  private readonly sketch: THREE.Mesh
  private readonly veil: THREE.Mesh
  private readonly cage: THREE.Mesh
  private readonly letters: THREE.Mesh
  private readonly family: string
  private shadowKey = ''
  private lastLook = ''
  private drawnAt = 0

  constructor(
    private readonly shape: Shape,
    private readonly studio: Studio,
  ) {
    this.family = getComputedStyle(document.documentElement).getPropertyValue('--font-switzer') || 'sans-serif'
    const { marble, ink, pen, depthOnly, lampView, weave } = studio

    const plain = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(shape.surface.attributes)) plain.setAttribute(name, attribute)
    plain.setIndex(new THREE.BufferAttribute(shape.sketch, 1))
    this.sketch = new THREE.Mesh(plain, marble)
    this.surface = new THREE.Mesh(shape.surface, marble)
    this.veil = new THREE.Mesh(shape.surface, depthOnly)
    this.letters = new THREE.Mesh(shape.letters, ink)
    this.cage = new THREE.Mesh(shape.cage, pen)
    this.letters.frustumCulled = this.cage.frustumCulled = false
    ;[this.veil, this.surface, this.cage, this.letters].forEach((mesh, i) => (mesh.renderOrder = i))

    this.pivot.rotation.order = 'YXZ'
    this.shadowPivot.rotation.order = 'YXZ'
    this.pivot.add(this.surface, this.sketch, this.veil, this.cage, this.letters)
    this.scene.add(this.pivot, weave.mesh)
    this.shadowPivot.add(new THREE.Mesh(shape.surface.index!.count > 300_000 ? plain : shape.surface, lampView))
    this.shadowScene.add(this.shadowPivot, weave.caster)
    this.resize()
  }

  /** Gives every letter its place on the page. The head unrolls: height becomes line, angle becomes column. */
  private typeset() {
    const text = BRIEF.join(' ')
    const { canvas, glyphs } = buildAtlas(text, this.family)
    const atlas = new THREE.CanvasTexture(canvas)
    atlas.colorSpace = THREE.NoColorSpace
    atlas.anisotropy = 4
    const { uniforms } = this.studio.ink
    ;(uniforms.uAtlas.value as THREE.Texture | null)?.dispose()
    uniforms.uAtlas.value = atlas

    const { letters } = this.shape
    const count = letters.instanceCount
    const page = setPage(BRIEF, this.family, viewport.w, viewport.h, count)
    uniforms.uPageSize.value = page.size
    uniforms.uPageWidth.value = page.width

    const point = letters.getAttribute('aPoint')
    const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => point.getY(b) - point.getY(a))
    const slot = letters.getAttribute('aSlot') as THREE.InstancedBufferAttribute
    const row = letters.getAttribute('aRow') as THREE.InstancedBufferAttribute
    const uv = letters.getAttribute('aUv') as THREE.InstancedBufferAttribute
    const box = letters.getAttribute('aBox') as THREE.InstancedBufferAttribute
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

  /* -------------------------------------------------------------- frame */

  resize() {
    this.studio.view.value.set(viewport.w, viewport.h)
    this.studio.camera.aspect = viewport.w / viewport.h
    this.typeset()
    this.shadowKey = this.lastLook = ''
  }

  /** Draws one hidden frame with everything switched on, so the GPU has seen it all once. */
  warm(gl: THREE.WebGLRenderer) {
    // The window may have changed while he was being built.
    if (this.studio.view.value.x !== viewport.w || this.studio.view.value.y !== viewport.h) this.resize()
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

    this.studio.weave.update(gl.getPixelRatio())
    const lamp = s.lamp > 0 ? `${dot.pose.x.toFixed(1)} ${dot.pose.y.toFixed(1)}` : ''
    const look = [w, h, gl.getPixelRatio(), this.studio.weave.stamp, lamp, ...Object.values(s)].join()
    const moved = look !== this.lastLook || again
    // Letters in the air never stand still. Everything else only moves when the visitor does.
    // Their drift is slow, so a screen with 120 or 240 frames a second does not have to draw all of it.
    const flying = s.glyphs > 0.002 && ((s.leave > 0 && s.leave < 1) || (s.settle > 0 && s.settle < 1))
    if (!moved && !(flying && time - this.drawnAt > 0.0095)) return
    this.lastLook = look
    this.drawnAt = time

    this.pivot.rotation.set(s.pitch, s.yaw, s.roll)
    this.shadowPivot.rotation.copy(this.pivot.rotation)

    // Lens shift: the head is always seen straight on, wherever it stands on the page.
    const distance = cameraDistance(s.h)
    this.studio.camera.position.set(0, 0, distance)
    this.studio.camera.setViewOffset(w, h, (0.5 - s.x) * w, (0.5 - s.y) * h, w, h)
    this.studio.camera.updateMatrixWorld()
    this.studio.eye.value.copy(this.studio.camera.position)

    this.aimLamp()

    const marbleShown = s.breakup < 1 || s.fill > 0
    const lettersShown = s.glyphs > 0.002
    const pageShown = lettersShown && s.leave > 0 && s.settle < 1
    const cageShown = s.cage > 0.001 && s.cageOut < 1

    const u = this.studio.marble.uniforms
    u.uRim.value = s.rim
    u.uBreak.value = s.breakup
    this.studio.fill.value = s.fill
    this.studio.light.uPower.value = s.key
    this.studio.light.uFillLight.value = s.fillLight

    const key = [this.studio.weave.stamp, s.yaw, s.pitch, s.cone, s.ax, s.ay, s.az, ...(this.studio.light.uKey.value as THREE.Vector3).toArray()].map((v) => (typeof v === 'number' ? v.toFixed(4) : v)).join()
    if (key !== this.shadowKey) {
      this.shadowKey = key
      gl.setRenderTarget(this.studio.shadowTarget)
      gl.setClearColor(0xffffff, 1)
      gl.clear(true, true, false)
      gl.setClearColor(0x000000, 0)
      gl.render(this.shadowScene, this.studio.lamp)
    }

    if (pageShown && moved) {
      // A small, whole David, only to give the page its light and dark.
      const [b, f] = [u.uBreak.value, u.uFill.value]
      u.uBreak.value = 0
      u.uFill.value = 1
      this.letters.visible = this.cage.visible = this.veil.visible = this.studio.weave.mesh.visible = this.surface.visible = false
      this.sketch.visible = true
      gl.setRenderTarget(this.studio.portraitTarget)
      gl.clear(true, true, false)
      gl.render(this.scene, this.studio.camera)
      u.uBreak.value = b
      u.uFill.value = f
    }

    this.sketch.visible = false
    this.surface.visible = marbleShown && s.key > 0.002
    this.veil.visible = cageShown && s.fill < 1
    this.cage.visible = cageShown
    this.letters.visible = lettersShown

    if (lettersShown) {
      const i = this.studio.ink.uniforms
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
      const p = this.studio.pen.uniforms
      p.uGrow.value = s.cage
      p.uOut.value = s.cageOut
      p.uWidth.value = viewport.mobile ? 0.8 : 0.95
    }

    gl.setRenderTarget(null)
    gl.clear(true, true, false)
    gl.render(this.scene, this.studio.camera)
    weave.drawn = true
  }

  /** The lamp is the dot itself in the marble scene, and a studio light before that. */
  private aimLamp() {
    const s = head
    const k = s.lamp
    const position = this.studio.light.uKey.value as THREE.Vector3
    position.set(s.lx, s.ly, s.lz)
    if (k > 0) {
      const centre = project(0, 0, 0, false)
      const unit = s.h * viewport.h * 0.5
      position.x = lerp(position.x, (dot.pose.x - centre.x) / unit, k)
      position.y = lerp(position.y, -(dot.pose.y - centre.y) / unit, k)
      position.z = lerp(position.z, 1.25, k)
    }
    const aim = this.studio.light.uAim.value as THREE.Vector3
    aim.set(s.ax, s.ay, s.az)
    const half = (s.cone * Math.PI) / 180
    ;(this.studio.light.uCone.value as THREE.Vector2).set(Math.cos(half * 0.3), Math.cos(half * 1.3))
    this.studio.lamp.fov = Math.min(80, s.cone * 2.6 + 4)
    this.studio.lamp.updateProjectionMatrix()
    this.studio.lamp.position.copy(position)
    this.studio.lamp.lookAt(aim)
    this.studio.lamp.updateMatrixWorld()
    ;(this.studio.light.uShadowMatrix.value as THREE.Matrix4).multiplyMatrices(this.studio.lamp.projectionMatrix, this.studio.lamp.matrixWorldInverse)
  }

  dispose() {
    for (const mesh of [this.surface, this.sketch, this.cage, this.letters]) mesh.geometry.dispose()
    this.studio.dispose()
  }
}
