import * as THREE from 'three'

/**
 * The way into the 3D. Starting up three.js alone keeps a phone busy for a tenth of a second,
 * so that happens first, by itself, and everything that builds on it comes after a breath.
 */
export const version = THREE.REVISION
export const loadCanvas = () => import('./Canvas')
