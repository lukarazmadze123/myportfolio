import sizes from '@/content/model.json'
import { viewport } from '@/engine/viewport'

export interface Quality {
  model: string
  /** Real size of the file, so the loader is right even behind a compressing server. */
  bytes: number
  shadow: number
  /** How many things he is made of, and how large their pictures are. */
  things: number
  pictures: string
}

function isWeak() {
  const cores = navigator.hardwareConcurrency ?? 4
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
  return cores <= 4 || memory <= 4
}

/** How many pixels a window of this size gets. */
export function pickSharpness() {
  const weak = isWeak()
  const dpr = window.devicePixelRatio || 1
  if (viewport.mobile || viewport.touch) return Math.min(dpr, weak ? 1.4 : 1.75)
  if (weak) return Math.min(dpr, 1.25)
  // A large screen has enough pixels as it is.
  const budget = Math.sqrt(3_200_000 / (viewport.w * viewport.h))
  return Math.min(dpr, 1.75, Math.max(0.8, budget))
}

export function pickQuality(): Quality {
  const weak = isWeak()
  if (viewport.mobile || viewport.touch) {
    return { model: '/models/david-lite.glb', bytes: sizes['david-lite.glb'], shadow: weak ? 1024 : 1536, things: weak ? 230 : 300, pictures: '/textures/things-small.webp' }
  }
  if (weak) {
    return { model: '/models/david-lite.glb', bytes: sizes['david-lite.glb'], shadow: 1536, things: 380, pictures: '/textures/things-small.webp' }
  }
  return { model: '/models/david.glb', bytes: sizes['david.glb'], shadow: 2048, things: 460, pictures: '/textures/things.webp' }
}
