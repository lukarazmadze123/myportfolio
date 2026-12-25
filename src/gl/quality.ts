import sizes from '@/content/model.json'
import { viewport } from '@/engine/viewport'

export interface Quality {
  model: string
  /** The pictures of the stone: its colour, its surface and its relief. */
  maps: { color: string; surface: string; detail: string }
  /** Cuts every face of the model into four, for a round outline. See shape.ts. */
  round: boolean
  /** Real size of these files together, so the loader is right even behind a compressing server. */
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

/** The stone is the same everywhere, only its relief comes in two sizes. */
function stone(detail: 'bust-detail.avif' | 'bust-detail-small.avif') {
  return {
    model: '/models/bust.glb',
    maps: { color: '/textures/bust-color.avif', surface: '/textures/bust-surface.avif', detail: `/textures/${detail}` },
    bytes: sizes['bust.glb'] + sizes['bust-color.avif'] + sizes['bust-surface.avif'] + sizes[detail],
  }
}

export function pickQuality(): Quality {
  const weak = isWeak()
  if (viewport.mobile || viewport.touch) {
    return { ...stone('bust-detail-small.avif'), round: false, shadow: weak ? 1024 : 1536, things: weak ? 280 : 360, pictures: '/textures/things-small.webp' }
  }
  if (weak) {
    return { ...stone('bust-detail-small.avif'), round: false, shadow: 1536, things: 460, pictures: '/textures/things-small.webp' }
  }
  return { ...stone('bust-detail.avif'), round: true, shadow: 2048, things: 560, pictures: '/textures/things.webp' }
}
