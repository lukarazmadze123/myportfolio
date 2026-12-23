import * as THREE from 'three'
import { director } from '@/engine/director'
import { cameraDistance, headRest } from '@/engine/head'
import { clamp, ease, unlerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'
import { weave } from '@/engine/weave'
import { weaveCaster, weaveFragment, weaveVertex } from './shaders/weave'

const MAX = 10

/** Letters of the headline as thin plates between David's curls. They hide, are hidden and cast shadows. */
export class Weave {
  readonly mesh: THREE.Mesh
  readonly caster: THREE.Mesh
  /** Changes whenever the lamp has to look again. */
  stamp = ''
  private readonly geometry = new THREE.BufferGeometry()
  private readonly material: THREE.ShaderMaterial
  private readonly shade: THREE.ShaderMaterial
  private readonly position = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3)
  private readonly uv = new THREE.BufferAttribute(new Float32Array(MAX * 8), 2)
  private readonly alpha = { value: 1 }
  private readonly cast = { value: 1 }
  private readonly atlas: { value: THREE.CanvasTexture | null } = { value: null }
  /** Plate corners in head units at rest, with the depth they rest at. */
  private plates: { x0: number; x1: number; y0: number; y1: number; z: number }[] = []
  private version = -1

  constructor(ink: THREE.Color, light: Record<string, THREE.IUniform>, lampDepth: THREE.Texture) {
    const index: number[] = []
    for (let i = 0; i < MAX; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    this.position.setUsage(THREE.DynamicDrawUsage)
    this.geometry.setAttribute('position', this.position)
    this.geometry.setAttribute('uv', this.uv)
    this.geometry.setIndex(index)
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: weaveVertex,
      fragmentShader: weaveFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...light, uAtlas: this.atlas, uInk: { value: ink }, uAlpha: this.alpha, uLampDepth: { value: lampDepth } },
    })
    this.shade = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: weaveVertex,
      fragmentShader: weaveCaster,
      side: THREE.DoubleSide,
      uniforms: { ...light, uAtlas: this.atlas, uCast: this.cast },
    })
    this.mesh = new THREE.Mesh(this.geometry, this.material)
    this.caster = new THREE.Mesh(this.geometry, this.shade)
    this.mesh.frustumCulled = this.caster.frustumCulled = false
    this.mesh.renderOrder = 4
  }

  /** Draws the glyphs at twice their size on screen and remembers where each one stands. */
  private build(dpr: number) {
    this.version = weave.version
    const letters = weave.letters.slice(0, MAX)
    this.plates = []
    this.geometry.setDrawRange(0, letters.length * 6)
    if (!letters.length) return
    const family = getComputedStyle(document.documentElement).getPropertyValue('--font-boska')
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const px = Math.min(letters[0].size * dpr * 2, 620)
    const font = `500 ${px}px ${family}`
    ctx.font = font
    const pad = Math.ceil(px * 0.03)
    const inks = letters.map(({ char }) => {
      const m = ctx.measureText(char)
      return { l: Math.ceil(m.actualBoundingBoxLeft) + pad, r: Math.ceil(m.actualBoundingBoxRight) + pad, a: Math.ceil(m.actualBoundingBoxAscent) + pad, d: Math.ceil(m.actualBoundingBoxDescent) + pad }
    })
    canvas.width = inks.reduce((sum, k) => sum + k.l + k.r, 0)
    canvas.height = Math.max(...inks.map((k) => k.a)) + Math.max(...inks.map((k) => k.d))
    const base = Math.max(...inks.map((k) => k.a))
    ctx.font = font
    ctx.fillStyle = '#fff'

    const rest = headRest(viewport.mobile)
    const distance = cameraDistance(rest.h)
    const unit = rest.h * viewport.h * 0.5
    let left = 0
    letters.forEach(({ char, x, y, size, z }, i) => {
      const k = inks[i]
      ctx.fillText(char, left + k.l, base)
      const [u0, u1] = [left / canvas.width, (left + k.l + k.r) / canvas.width]
      const [v0, v1] = [1 - (base + k.d) / canvas.height, 1 - (base - k.a) / canvas.height]
      this.uv.array.set([u0, v0, u1, v0, u1, v1, u0, v1], i * 8)
      // Undo the perspective, so that from the first camera position it lands on its HTML twin.
      const s = size / px
      const scale = (distance - z) / distance / unit
      this.plates.push({
        x0: (x - k.l * s - rest.x * viewport.w) * scale,
        x1: (x + k.r * s - rest.x * viewport.w) * scale,
        y0: -(y + k.d * s - rest.y * viewport.h) * scale,
        y1: -(y - k.a * s - rest.y * viewport.h) * scale,
        z,
      })
      left += k.l + k.r
    })
    this.uv.needsUpdate = true
    this.atlas.value?.dispose()
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.NoColorSpace
    texture.anisotropy = 8
    this.atlas.value = texture
  }

  /** The camera moves in and passes them. Returns whether there is anything left to draw. */
  update(dpr: number) {
    if (this.version !== weave.version) this.build(dpr)
    const t = director.time('opening')
    const on = this.plates.length > 0 && t < 0.62
    this.mesh.visible = this.caster.visible = on
    this.stamp = on ? `${this.version}:${t.toFixed(4)}` : ''
    if (!on) return
    const go = ease.inQuad(unlerp(0.03, 0.62, t))
    this.alpha.value = 1 - clamp((t - (viewport.mobile ? 0.26 : 0.4)) / 0.16)
    // Their shadows let go of his face long before they pass the camera.
    this.cast.value = weave.fit * (1 - clamp((t - 0.1) / 0.16))
    const distance = cameraDistance(headRest(viewport.mobile).h)
    this.plates.forEach((p, i) => {
      const z = p.z + go * distance * (0.57 + i * 0.022)
      this.position.array.set([p.x0, p.y0, z, p.x1, p.y0, z, p.x1, p.y1, z, p.x0, p.y1, z], i * 12)
    })
    this.position.needsUpdate = true
  }

  dispose() {
    this.geometry.dispose()
    this.material.dispose()
    this.shade.dispose()
    this.atlas.value?.dispose()
  }
}
