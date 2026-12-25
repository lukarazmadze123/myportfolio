import { viewport } from '@/engine/viewport'

/**
 * One rectangle as large as the stage, with a shader of its own: for photographs that need more than the browser
 * can do with them. Everything here is a few calls to WebGL, three.js belongs to the bust.
 */

const VERTEX = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0., 1.);
}`

/** Every shader starts with this. `at` is the place on the stage in CSS pixels, from the top left. */
const HEAD = /* glsl */ `#version 300 es
precision highp float;
/* Size of the canvas and its pixels per CSS pixel. */
uniform vec3 uStage;
out vec4 outColor;
vec2 place() { return vec2(gl_FragCoord.x, uStage.y - gl_FragCoord.y) / uStage.z; }
`

export class Pane {
  readonly canvas = document.createElement('canvas')
  readonly gl: WebGL2RenderingContext | null
  /** Pixels of the canvas per CSS pixel. */
  ratio = 1
  private program: WebGLProgram | null = null
  private spots = new Map<string, WebGLUniformLocation | null>()

  /** After the graphics card has dropped everything, `again` has to bring the pictures back. */
  constructor(
    private readonly fragment: string,
    again: () => void,
  ) {
    this.gl = this.canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false })
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.program = null
      this.spots.clear()
      again()
    })
  }

  /** Where a value of the shader goes. */
  spot(name: string) {
    if (!this.spots.has(name)) this.spots.set(name, this.gl!.getUniformLocation(this.program!, name))
    return this.spots.get(name)!
  }

  /** Clears the stage and gets the shader ready. Nothing comes back when there is nothing to draw with. */
  begin() {
    const { gl, canvas } = this
    if (!gl || gl.isContextLost()) return null
    const ratio = (this.ratio = Math.min(window.devicePixelRatio || 1, 1.5))
    const [width, height] = [Math.round(viewport.w * ratio), Math.round(viewport.h * ratio)]
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    this.program ??= this.link(gl)
    gl.viewport(0, 0, width, height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(this.program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.uniform3f(this.spot('uStage'), width, height, ratio)
    return gl
  }

  /**
   * Puts a picture on the graphics card. `exact` is for pictures of numbers, which must not be mixed with their
   * neighbours, `small` for pictures that are often drawn much smaller than they are.
   */
  upload(bitmap: ImageBitmap, how?: 'exact' | 'small') {
    const { gl } = this
    if (!gl) return null
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, how === 'exact' ? gl.NEAREST : how === 'small' ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, how === 'exact' ? gl.NEAREST : gl.LINEAR)
    if (how === 'small') gl.generateMipmap(gl.TEXTURE_2D)
    // The card takes a picture over when something is painted with it for the first time, and that takes a moment.
    // Better now, unseen, than in the first frame of the scene.
    this.program ??= this.link(gl)
    gl.useProgram(this.program)
    gl.colorMask(false, false, false, false)
    gl.viewport(0, 0, 1, 1)
    this.paint()
    gl.colorMask(true, true, true, true)
    return texture
  }

  /** Lends a picture to the shader under a name. */
  bind(name: string, texture: WebGLTexture, unit: number) {
    const gl = this.gl!
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(this.spot(name), unit)
  }

  paint() {
    this.gl!.drawArrays(this.gl!.TRIANGLES, 0, 3)
  }

  private link(gl: WebGL2RenderingContext) {
    const program = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, HEAD + this.fragment],
    ] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) console.error(gl.getProgramInfoLog(program))
    return program
  }
}

/**
 * A picture, unpacked beside the page and not in it, or the page would stand still for a moment. One with holes
 * that is drawn small is best multiplied with its holes right away, or their colour would creep in at the edges.
 */
export async function fetchPicture(src: string, premultiply = false) {
  const response = await fetch(src)
  if (!response.ok) throw new Error(`${src}: ${response.status}`)
  return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: premultiply ? 'premultiply' : 'none' })
}

/** When the browser has nothing better to do. */
export const quiet = () => new Promise<void>((done) => (window.requestIdleCallback ? window.requestIdleCallback(() => done()) : window.setTimeout(done, 200)))
