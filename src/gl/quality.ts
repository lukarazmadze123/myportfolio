import sizes from '@/content/model.json'
import { viewport } from '@/engine/viewport'

export interface Quality {
  model: string
  /** Real size of the file, so the loader is right even behind a compressing server. */
  bytes: number
  dpr: number
  shadow: number
  glyphs: number
  portrait: number
}

export function pickQuality(): Quality {
  const cores = navigator.hardwareConcurrency ?? 4
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
  const weak = cores <= 4 || memory <= 4
  const dpr = window.devicePixelRatio || 1
  if (viewport.mobile || viewport.touch) {
    return { model: '/models/david-lite.glb', bytes: sizes['david-lite.glb'], dpr: Math.min(dpr, weak ? 1.4 : 1.75), shadow: weak ? 1024 : 1536, glyphs: weak ? 2600 : 3600, portrait: 200 }
  }
  if (weak) {
    return { model: '/models/david-lite.glb', bytes: sizes['david-lite.glb'], dpr: Math.min(dpr, 1.25), shadow: 1536, glyphs: 5200, portrait: 260 }
  }
  // A large screen has enough pixels as it is.
  const budget = Math.sqrt(3_200_000 / (viewport.w * viewport.h))
  return { model: '/models/david.glb', bytes: sizes['david.glb'], dpr: Math.min(dpr, 1.75, Math.max(0.8, budget)), shadow: 2048, glyphs: 9800, portrait: 360 }
}
