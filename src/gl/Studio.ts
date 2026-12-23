import * as THREE from 'three'
import { FOV } from '@/engine/head'
import { PEN } from '@/engine/roles'
import { meet } from './meet'
import type { Quality } from './quality'
import { cageFragment, cageVertex } from './shaders/cage'
import { lettersFragment, lettersVertex } from './shaders/letters'
import { depthFragment, depthVertex, lampFragment, marbleFragment, marbleVertex } from './shaders/marble'
import { Weave } from './Weave'

const IVORY = new THREE.Color().setRGB(0.937, 0.91, 0.863)
const ORANGE = new THREE.Color().setRGB(1, 0.102, 0.006)

/**
 * Lamp, camera and materials: everything the portrait needs besides David himself.
 * It is set up first, so the graphics card compiles the shaders while he is still being downloaded.
 */
export class Studio {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40)
  readonly lamp = new THREE.PerspectiveCamera(38, 1, 0.6, 9)
  readonly shadowTarget: THREE.WebGLRenderTarget
  /** A small, whole David, only to give the page of letters its light and dark. */
  readonly portraitTarget: THREE.WebGLRenderTarget

  readonly light: Record<string, THREE.IUniform>
  readonly eye = { value: new THREE.Vector3() }
  readonly view = { value: new THREE.Vector2() }
  readonly fill = { value: 0 }

  readonly marble: THREE.ShaderMaterial
  readonly ink: THREE.ShaderMaterial
  readonly pen: THREE.ShaderMaterial
  readonly depthOnly: THREE.ShaderMaterial
  readonly lampView: THREE.ShaderMaterial
  readonly weave: Weave

  constructor(readonly quality: Quality) {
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
        uFill: this.fill,
        uExposure: { value: 1.05 },
      },
    })
    this.depthOnly = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: depthVertex, fragmentShader: depthFragment, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })
    this.lampView = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: depthVertex, fragmentShader: lampFragment, side: THREE.DoubleSide })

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
        uFill: this.fill,
        uOut: { value: 0 },
        uWidth: { value: 1 },
      },
    })
    this.weave = new Weave(IVORY, this.light, this.shadowTarget.texture)
  }

  /** Compiles every material on a stand-in, all of them at once. */
  async compile(gl: THREE.WebGLRenderer) {
    const flat = new THREE.BufferGeometry()
    flat.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
    // Whether a shape has normals is part of the program, so the stone needs a stand-in that has them.
    const round = flat.clone()
    round.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(9), 3))
    const scene = new THREE.Scene()
    for (const material of [this.marble, this.depthOnly, this.lampView]) scene.add(new THREE.Mesh(round, material))
    for (const material of [this.ink, this.pen]) scene.add(new THREE.Mesh(flat, material))
    scene.add(this.weave.mesh, this.weave.caster)
    await meet(gl, scene, this.camera)
  }

  dispose() {
    this.shadowTarget.dispose()
    this.portraitTarget.dispose()
    this.weave.dispose()
    for (const material of [this.marble, this.ink, this.pen, this.depthOnly, this.lampView]) material.dispose()
  }
}
