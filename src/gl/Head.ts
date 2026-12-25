import * as THREE from 'three'
import { dot } from '@/engine/dot'
import { cameraDistance, head, headUnit, project } from '@/engine/head'
import { clamp } from '@/engine/math'
import { pointer } from '@/engine/pointer'
import { viewport } from '@/engine/viewport'
import { WALL } from './shaders/chunks'
import type { Shape } from './shape'
import { sheet, type Studio } from './Studio'
import { Things } from './Things'

/** The sun is so far away that its light is as good as parallel. */
const SUN = 7
/** The window is this far in front of the wall, in head units. */
const WINDOW = 2.2
/** One storey of it, from beam to beam, in screens: the lace falls into his hair and the railing on his neck. */
const STOREY = 1.5
/** Height to width of one bay, from scripts/build-wall.mjs. */
const BAY = 1.33

/** The bust in front of its wall: as stone, as things and as lines, and how the light falls on both. */
export class Head {
  readonly scene = new THREE.Scene()

  private readonly pivot = new THREE.Group()
  private readonly shadowScene = new THREE.Scene()
  private readonly shadowPivot = new THREE.Group()
  private readonly castScene = new THREE.Scene()
  private readonly castPivot = new THREE.Group()
  private readonly surface: THREE.Mesh
  private readonly veil: THREE.Mesh
  private readonly cage: THREE.Mesh
  private readonly things: Things
  private readonly pixels = new THREE.Vector2()
  private shadowKey = ''
  private lastLook = ''
  private later = 0

  constructor(
    shape: Shape,
    private readonly studio: Studio,
  ) {
    const { marble, pen, depthOnly, lampView, wall, cast } = studio

    // The same stone in the artist's own faces, for passes nobody sees up close.
    const plain = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(shape.surface.attributes)) plain.setAttribute(name, attribute)
    plain.setIndex(new THREE.BufferAttribute(shape.sketch, 1))
    this.surface = new THREE.Mesh(shape.surface, marble)
    this.veil = new THREE.Mesh(shape.surface, depthOnly)
    this.cage = new THREE.Mesh(shape.cage, pen)
    this.things = new Things(shape.seats, studio.light, studio.pictures)
    const ground = new THREE.Mesh(sheet(), wall)
    const shadow = new THREE.Mesh(plain, cast)
    for (const mesh of [this.cage, ground, shadow]) mesh.frustumCulled = false
    ;[ground, this.veil, this.surface, this.things.mesh, this.cage].forEach((mesh, i) => (mesh.renderOrder = i))

    for (const pivot of [this.pivot, this.shadowPivot, this.castPivot]) pivot.rotation.order = 'YXZ'
    this.pivot.add(this.surface, this.veil, this.cage)
    this.scene.add(ground, this.pivot, this.things.mesh)
    this.shadowPivot.add(new THREE.Mesh(shape.surface.index!.count > 300_000 ? plain : shape.surface, lampView))
    this.shadowScene.add(this.shadowPivot)
    this.castPivot.add(shadow)
    this.castScene.add(this.castPivot, this.things.shadow)
    this.fit()
  }

  /* -------------------------------------------------------------- frame */

  /** Follows the window. */
  private fit() {
    this.studio.view.value.set(viewport.w, viewport.h)
    this.studio.camera.aspect = viewport.w / viewport.h
    this.shadowKey = this.lastLook = ''
  }

  private get fits() {
    const { x, y } = this.studio.view.value
    return x === viewport.w && y === viewport.h
  }

  /** The collection takes a moment to lay out again, so it waits until the size stays. */
  private refit() {
    this.fit()
    window.clearTimeout(this.later)
    this.later = window.setTimeout(() => {
      this.things.layout()
      this.lastLook = ''
    }, 160)
  }

  /** Draws one hidden frame with everything switched on, so the GPU has seen it all once. */
  warm(gl: THREE.WebGLRenderer) {
    // The window may have changed while he was being built.
    if (!this.fits) {
      this.fit()
      this.things.layout()
    }
    const keep = { ...head }
    Object.assign(head, { things: 1, breakup: 0.5, leave: 0.5, cage: 0.5, sun: 1 })
    this.render(gl, true, 0)
    Object.assign(head, keep)
    this.shadowKey = this.lastLook = ''
    gl.setRenderTarget(null)
    gl.clear()
  }

  render(gl: THREE.WebGLRenderer, again: boolean, dt: number) {
    const { w, h } = viewport
    const s = head

    if (!this.fits) this.refit()
    // Whoever moves the mouse moves the sun a little, and with it every shadow on the page.
    const glance = pointer.seen * (1 - s.lamp)
    const sun = { x: s.sx - (pointer.x - 0.5) * 0.11 * glance, y: s.sy + (pointer.y - 0.5) * 0.09 * glance }
    const lamp = s.lamp > 0 ? `${dot.pose.x.toFixed(1)} ${dot.pose.y.toFixed(1)}` : `${sun.x.toFixed(4)} ${sun.y.toFixed(4)}`
    const look = [w, h, gl.getPixelRatio(), lamp, ...Object.values(s)].join()
    const thingsShown = s.things > 0.002 && s.shrink < 1
    // The things swing back when the hand has gone. Everything else only moves when the visitor does.
    const moved = look !== this.lastLook || again
    const swinging = thingsShown && this.things.push(Math.min(dt, 0.05), moved)
    if (!moved && !swinging) return
    this.lastLook = look

    for (const pivot of [this.pivot, this.shadowPivot, this.castPivot]) pivot.rotation.set(s.pitch, s.yaw, s.roll)

    // Lens shift: the head is always seen straight on, wherever it stands on the page.
    const { camera, light, breakup, fill } = this.studio
    const distance = cameraDistance(s.h)
    camera.position.set(0, 0, distance)
    camera.setViewOffset(w, h, (0.5 - s.x) * w, (0.5 - s.y) * h, w, h)
    camera.updateMatrixWorld()
    this.studio.eye.value.copy(camera.position)

    this.aimLight(sun.x, sun.y)
    this.placeWindow(sun.x - s.sx, sun.y - s.sy, distance)

    // The core under the things goes when they fly off, is back when they come home, and goes for good with them.
    const gone = s.shrink > 0 ? s.shrink : s.settle > 0 ? 1 - clamp(s.settle * 1.7 - 0.7) : clamp(s.leave * 1.6 - 0.12)
    const marbleShown = s.breakup < 1 || s.fill > 0 || (thingsShown && gone < 1)
    const cageShown = s.cage > 0.001 && s.cageOut < 1

    this.studio.marble.uniforms.uRim.value = s.rim
    breakup.value = s.breakup
    fill.value = s.fill
    this.studio.gone.value = thingsShown ? gone : 1
    this.things.mesh.visible = this.things.shadow.visible = thingsShown
    if (thingsShown) this.things.place(s)
    light.uSun.value = s.sun
    light.uDusk.value = s.dusk
    light.uSky.value = s.sky
    light.uLamp.value = s.lamp

    const key = [s.yaw, s.pitch, s.roll, ...(light.uKey.value as THREE.Vector3).toArray()].map((v) => v.toFixed(4)).join()
    if (key !== this.shadowKey) {
      this.shadowKey = key
      gl.setRenderTarget(this.studio.shadowTarget)
      gl.clear(true, true, false)
      gl.render(this.shadowScene, this.studio.lamp)
    }

    // His shadow on the wall. The light of a lamp close by has softer edges than the sun.
    gl.getDrawingBufferSize(this.pixels)
    this.studio.resize(this.pixels.x, this.pixels.y)
    gl.setRenderTarget(this.studio.castTarget)
    gl.clear(true, false, false)
    this.castPivot.visible = marbleShown
    if (marbleShown || thingsShown) {
      gl.render(this.castScene, camera)
      this.studio.blur(gl, (headUnit() * (this.pixels.y / h) * 0.5) * (s.lamp > 0 ? 0.045 : 0.02))
    }

    this.surface.visible = marbleShown
    this.veil.visible = cageShown && s.fill < 1
    this.cage.visible = cageShown
    if (cageShown) {
      const p = this.studio.pen.uniforms
      p.uGrow.value = s.cage
      p.uOut.value = s.cageOut
      p.uWidth.value = viewport.mobile ? 0.8 : 0.95
    }

    gl.setRenderTarget(null)
    gl.clear(true, true, false)
    gl.render(this.scene, camera)
  }

  /** The sun over the street, or the dot itself in the last scene. */
  private aimLight(sx: number, sy: number) {
    const s = head
    const { light, lamp } = this.studio
    const from = light.uKey.value as THREE.Vector3
    if (s.lamp > 0) {
      const centre = project(0, 0, 0, false)
      const unit = headUnit()
      from.set((dot.pose.x - centre.x) / unit, -(dot.pose.y - centre.y) / unit, 1.25)
    } else from.set(sx, sy, 1).multiplyScalar(SUN)

    // The cone is just wide enough for him, down to where the screen cuts him off.
    const reach = 1.35
    const aim = new THREE.Vector3(0, -0.32, -0.2)
    const away = from.distanceTo(aim)
    lamp.fov = Math.min(110, (Math.asin(Math.min(0.82, reach / away)) * 360) / Math.PI)
    lamp.near = Math.max(0.18, away - 1.6)
    lamp.far = away + 1.9
    lamp.updateProjectionMatrix()
    lamp.position.copy(from)
    lamp.lookAt(aim)
    lamp.updateMatrixWorld()
    ;(light.uShadowMatrix.value as THREE.Matrix4).multiplyMatrices(lamp.projectionMatrix, lamp.matrixWorldInverse)
    // Depth is not linear: the same step is worth less the further away it is.
    light.uBias.value = (0.007 * lamp.near * lamp.far) / ((lamp.far - lamp.near) * away * away)
  }

  /** Pins the shadow of the window to the wall, which moves with the page and not with him. */
  private placeWindow(dx: number, dy: number, distance: number) {
    const { w, h, mobile } = viewport
    const s = head
    const unit = (headUnit() * distance) / (distance - WALL)
    const [left, top] = [s.x * w, s.y * h]
    ;(this.studio.wall.uniforms.uFrame.value as THREE.Vector4).set((w / 2 - left) / unit, (top - h / 2) / unit, w / 2 / unit, h / 2 / unit)
    const tall = h * STOREY
    const wide = tall / BAY
    // On a wide screen a post stands between the words and him. One storey passes while the page moves by one screen:
    // the sun goes on too, and he ends up in the same good light.
    const x = mobile ? -wide * 0.3 : w * 0.52 - wide
    const y = -h * 0.335 - s.pan * tall
    ;(this.studio.light.uPane.value as THREE.Vector4).set((x - left) / unit - dx * WINDOW, (top - y - tall) / unit - dy * WINDOW, wide / unit, tall / unit)
  }

  dispose() {
    window.clearTimeout(this.later)
    this.things.dispose()
    for (const mesh of [this.surface, this.cage]) mesh.geometry.dispose()
    this.studio.dispose()
  }
}
