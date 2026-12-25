import * as THREE from 'three'
import { FOV } from '@/engine/head'
import { PEN } from '@/engine/roles'
import { meet } from './meet'
import type { Quality } from './quality'
import type { Maps } from './shape'
import { cageFragment, cageVertex } from './shaders/cage'
import { depthFragment, depthVertex, lampFragment, marbleFragment, marbleVertex } from './shaders/marble'
import { castFragment, castVertex, softenFragment, softenVertex, wallFragment, wallVertex } from './shaders/wall'

const CHALK = new THREE.Color().setRGB(0.933, 0.941, 0.91)
/** Brick in linear light, as it comes back from the disc behind him. */
const BRICK = new THREE.Color().setRGB(0.62, 0.075, 0.03)
/** What the paint fades into where no light falls. */
const SHADE = new THREE.Color().setRGB(0.035, 0.066, 0.058)

/** Painted straight over what is there, with its own alpha. */
const over = {
  transparent: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const

/** A sheet as large as the picture. */
export function sheet() {
  const flat = new THREE.BufferGeometry()
  flat.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  return flat
}

/**
 * Light, camera, wall and materials: everything the portrait needs besides the bust itself.
 * It is set up first, so the graphics card compiles the shaders while he is still being downloaded.
 */
export class Studio {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40)
  readonly lamp = new THREE.PerspectiveCamera(38, 1, 0.6, 9)
  readonly shadowTarget: THREE.WebGLRenderTarget
  /** What stands between the light and the wall, seen from where the visitor is. */
  readonly castTarget: THREE.WebGLRenderTarget
  private readonly softTarget: THREE.WebGLRenderTarget

  readonly light: Record<string, THREE.IUniform>
  readonly eye = { value: new THREE.Vector3() }
  readonly view = { value: new THREE.Vector2() }
  readonly breakup = { value: 0 }
  readonly fill = { value: 0 }
  /** How much of the dark core under the things has gone with them. */
  readonly gone = { value: 1 }
  pictures!: THREE.Texture

  readonly marble: THREE.ShaderMaterial
  readonly pen: THREE.ShaderMaterial
  readonly depthOnly: THREE.ShaderMaterial
  readonly lampView: THREE.ShaderMaterial
  readonly wall: THREE.ShaderMaterial
  readonly cast: THREE.ShaderMaterial
  private readonly soften: THREE.ShaderMaterial
  private readonly softScene = new THREE.Scene()
  private readonly plain = new THREE.Camera()

  constructor(readonly quality: Quality) {
    this.shadowTarget = new THREE.WebGLRenderTarget(quality.shadow, quality.shadow, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    const depth = new THREE.DepthTexture(quality.shadow, quality.shadow, THREE.UnsignedIntType)
    depth.compareFunction = THREE.LessEqualCompare
    depth.minFilter = THREE.LinearFilter
    depth.magFilter = THREE.LinearFilter
    this.shadowTarget.depthTexture = depth
    const grey = { format: THREE.RedFormat, depthBuffer: false, generateMipmaps: false } as const
    this.castTarget = new THREE.WebGLRenderTarget(4, 4, grey)
    this.softTarget = new THREE.WebGLRenderTarget(4, 4, grey)

    this.light = {
      uKey: { value: new THREE.Vector3() },
      uSun: { value: 1 },
      uDusk: { value: 0 },
      uLamp: { value: 0 },
      uSky: { value: 1 },
      uShadow: { value: depth },
      uShadowMatrix: { value: new THREE.Matrix4() },
      uShadowTexel: { value: 1 / quality.shadow },
      uBias: { value: 0.001 },
      uWindow: { value: null },
      uPane: { value: new THREE.Vector4(0, 0, 1, 1) },
    }

    this.marble = new THREE.ShaderMaterial({
      ...over,
      glslVersion: THREE.GLSL3,
      vertexShader: marbleVertex,
      fragmentShader: marbleFragment,
      side: THREE.DoubleSide,
      depthWrite: true,
      uniforms: {
        ...this.light,
        uEye: this.eye,
        uRimColor: { value: BRICK },
        uRim: { value: 0 },
        uColor: { value: null },
        uSurface: { value: null },
        uDetail: { value: null },
        uBreak: this.breakup,
        uFill: this.fill,
        uGone: this.gone,
        uExposure: { value: 0.94 },
      },
    })
    this.depthOnly = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: depthVertex, fragmentShader: depthFragment, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })
    this.lampView = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: depthVertex, fragmentShader: lampFragment, side: THREE.DoubleSide, colorWrite: false })

    this.wall = new THREE.ShaderMaterial({
      ...over,
      glslVersion: THREE.GLSL3,
      vertexShader: wallVertex,
      fragmentShader: wallFragment,
      depthTest: false,
      depthWrite: false,
      uniforms: { ...this.light, uFrame: { value: new THREE.Vector4() }, uCast: { value: this.castTarget.texture }, uShade: { value: SHADE } },
    })
    this.cast = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: castVertex,
      fragmentShader: castFragment,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      uniforms: { ...this.light, uBreak: this.breakup, uFill: this.fill, uGone: this.gone },
    })
    this.soften = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: softenVertex,
      fragmentShader: softenFragment,
      depthTest: false,
      depthWrite: false,
      uniforms: { uFrom: { value: null }, uStep: { value: new THREE.Vector2() } },
    })
    const blur = new THREE.Mesh(sheet(), this.soften)
    blur.frustumCulled = false
    this.softScene.add(blur)

    this.pen = new THREE.ShaderMaterial({
      ...over,
      glslVersion: THREE.GLSL3,
      vertexShader: cageVertex,
      fragmentShader: cageFragment,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        ...this.light,
        uEye: this.eye,
        uView: this.view,
        uInk: { value: CHALK },
        uPen: { value: new THREE.Vector3(...PEN) },
        uGrow: { value: 0 },
        uFill: this.fill,
        uOut: { value: 0 },
        uWidth: { value: 1 },
      },
    })
  }

  /** The pictures of the stone, once they have arrived with his shape. */
  dress({ color, surface, detail }: Maps) {
    const picture = (bitmap: ImageBitmap, colorSpace: THREE.ColorSpace) => {
      const texture = new THREE.Texture(bitmap)
      texture.colorSpace = colorSpace
      // Their rows are counted from the top, like the model counts them.
      texture.flipY = false
      texture.generateMipmaps = true
      texture.minFilter = THREE.LinearMipmapLinearFilter
      texture.anisotropy = 8
      texture.needsUpdate = true
      return texture
    }
    const { uniforms } = this.marble
    uniforms.uColor.value = picture(color, THREE.SRGBColorSpace)
    uniforms.uSurface.value = picture(surface, THREE.NoColorSpace)
    uniforms.uDetail.value = picture(detail, THREE.NoColorSpace)
  }

  /** The window that the sun comes through, and the pictures of the things. */
  async load() {
    const [frame, pictures] = await Promise.all([new THREE.TextureLoader().loadAsync('/textures/window.webp'), this.loadPictures()])
    this.pictures = pictures
    frame.wrapS = frame.wrapT = THREE.RepeatWrapping
    frame.colorSpace = THREE.NoColorSpace
    frame.anisotropy = 4
    this.light.uWindow.value = frame
  }

  /** Unpacked beside the page and not in it, or the page would stand still for a moment. */
  private async loadPictures() {
    const response = await fetch(this.quality.pictures)
    if (!response.ok) throw new Error(`Could not load ${this.quality.pictures}`)
    const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' })
    const pictures = new THREE.Texture(bitmap)
    pictures.colorSpace = THREE.NoColorSpace
    pictures.flipY = false
    pictures.generateMipmaps = true
    pictures.minFilter = THREE.LinearMipmapLinearFilter
    pictures.needsUpdate = true
    return pictures
  }

  /** The shadow picture has half the pixels of the page. Nobody can tell, a shadow has no fine edges. */
  resize(width: number, height: number) {
    const [w, h] = [Math.max(4, Math.round(width / 2)), Math.max(4, Math.round(height / 2))]
    if (this.castTarget.width === w && this.castTarget.height === h) return
    this.castTarget.setSize(w, h)
    this.softTarget.setSize(w, h)
  }

  /** Takes the edge off the shadow on the wall. `reach` is how far it spreads, in pixels of the shadow picture. */
  blur(gl: THREE.WebGLRenderer, reach: number) {
    const { uFrom, uStep } = this.soften.uniforms
    const { width, height } = this.castTarget
    for (const share of [0.42, 1]) {
      uFrom.value = this.castTarget.texture
      uStep.value.set((reach * share) / 3.2 / width, 0)
      gl.setRenderTarget(this.softTarget)
      gl.render(this.softScene, this.plain)
      uFrom.value = this.softTarget.texture
      uStep.value.set(0, (reach * share) / 3.2 / height)
      gl.setRenderTarget(this.castTarget)
      gl.render(this.softScene, this.plain)
    }
  }

  private get materials() {
    return [this.marble, this.pen, this.depthOnly, this.lampView, this.wall, this.cast, this.soften]
  }

  /** Compiles every material on a stand-in, all of them at once. */
  async compile(gl: THREE.WebGLRenderer) {
    const flat = new THREE.BufferGeometry()
    flat.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
    // Whether a shape has normals is part of the program, so the stone needs a stand-in that has them.
    const round = flat.clone()
    round.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9), 3))
    const scene = new THREE.Scene()
    const stone = [this.marble, this.depthOnly, this.lampView, this.cast]
    for (const material of this.materials) scene.add(new THREE.Mesh(stone.includes(material) ? round : flat, material))
    await meet(gl, scene, this.camera)
  }

  dispose() {
    for (const target of [this.shadowTarget, this.castTarget, this.softTarget]) target.dispose()
    ;(this.light.uWindow.value as THREE.Texture | null)?.dispose()
    this.pictures?.dispose()
    for (const name of ['uColor', 'uSurface', 'uDetail']) (this.marble.uniforms[name].value as THREE.Texture | null)?.dispose()
    for (const material of this.materials) material.dispose()
  }
}
