import type * as THREE from 'three'
import { breathe } from '@/engine/breathe'

/**
 * Compiles whatever is in a scene and introduces the programs one by one. The first time a program is used,
 * three.js asks the graphics card about each of its settings and waits for every answer.
 */
export async function meet(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  await gl.compileAsync(scene, camera)
  for (const { material } of scene.children as THREE.Mesh[]) {
    await breathe()
    const { currentProgram } = gl.properties.get(material) as { currentProgram?: { getUniforms: () => unknown; getAttributes: () => unknown } }
    currentProgram?.getUniforms()
    currentProgram?.getAttributes()
  }
}
