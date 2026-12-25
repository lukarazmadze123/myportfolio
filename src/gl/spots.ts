import * as THREE from 'three'
import { meet } from './meet'
import { FRONTS, NOISE } from './shaders/chunks'

const vertex = /* glsl */ `
uniform vec2 uGrid;
flat out vec4 vSpot;
${NOISE}
${FRONTS}
void main() {
  float id = float(gl_VertexID);
  vec2 cell = vec2(mod(id, uGrid.x), floor(id / uGrid.x)) + .5;
  gl_Position = vec4(cell / uGrid * 2. - 1., 0., 1.);
  gl_PointSize = 1.;
  vSpot = vec4(frontBreak(position), frontFill(position), 0., 1.);
}
`
const fragment = /* glsl */ `
precision highp float;
flat in vec4 vSpot;
out vec4 outColor;
void main() { outColor = vSpot; }
`

/**
 * What never changes about a spot on the stone: when it breaks off and when it heals.
 * It takes a handful of noise functions to know, so the GPU works it out once for every vertex,
 * writes it into a small picture, and from then on it is a plain attribute.
 */
export class Spots {
  private readonly uniforms = { uGrid: { value: new THREE.Vector2() } }
  private readonly material = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms, depthTest: false, depthWrite: false })
  private readonly points = new THREE.Points(new THREE.BufferGeometry(), this.material)
  private readonly scene = new THREE.Scene().add(this.points)
  private readonly camera = new THREE.Camera()
  private readonly compiled: Promise<unknown>

  /** The shader is long. It starts to compile here, while the model is still on its way. */
  constructor(private readonly gl: THREE.WebGLRenderer) {
    this.points.frustumCulled = false
    this.points.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3))
    this.compiled = meet(gl, this.scene, this.camera)
  }

  async bake(surface: THREE.BufferGeometry) {
    const { gl, uniforms } = this
    const count = surface.getAttribute('position').count
    const width = 512
    const height = Math.ceil(count / width)
    const full = gl.extensions.has('EXT_color_buffer_float')
    const target = new THREE.WebGLRenderTarget(width, height, {
      type: full ? THREE.FloatType : THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    })
    await this.compiled
    this.points.geometry = new THREE.BufferGeometry()
    this.points.geometry.setAttribute('position', surface.getAttribute('position'))
    uniforms.uGrid.value.set(width, height)

    const size = width * height * 4
    const raw = full ? new Float32Array(size) : new Uint16Array(size)
    gl.setRenderTarget(target)
    gl.clear()
    gl.render(this.scene, this.camera)
    gl.setRenderTarget(null)
    await gl.readRenderTargetPixelsAsync(target, 0, 0, width, height, raw)
    const read = (i: number) => (full ? raw[i] : THREE.DataUtils.fromHalfFloat(raw[i]))
    const front = new Uint16Array(count * 2)
    for (let i = 0; i < count; i++) {
      front[i * 2] = read(i * 4) * 65535
      front[i * 2 + 1] = read(i * 4 + 1) * 65535
    }
    target.dispose()
    this.material.dispose()

    surface.setAttribute('aFront', new THREE.BufferAttribute(front, 2, true))
  }
}
