import * as THREE from 'three'
import { seeded } from '@/engine/math'
import atlas from '@/content/things.json'
import type { Parts } from './shape'

export type Kind = keyof typeof atlas.cells
export const KINDS = Object.keys(atlas.cells) as Kind[]
/** Width to height. */
export const aspect = (kind: Kind) => atlas.cells[kind].w / atlas.cells[kind].h

/** A place on his head and the thing that takes it. Lengths are head units, see FACE in engine/roles. */
export interface Seat {
  kind: Kind
  point: THREE.Vector3
  normal: THREE.Vector3
  /** The longer side. */
  size: number
  turn: number
  flip: boolean
  /** When the stone under it breaks off, 0..1. */
  front: number
  /** How much of the sky this spot sees. */
  open: number
  /** How far it stands out from its neighbours. */
  over: number
}

type Look = [kind: Kind, x: number, y: number, size: number, turn?: number, flip?: boolean, over?: number]

/**
 * His features, seen from the front: x to the right, y up. He looks at the visitor through two lenses,
 * under brows that are curly braces, with a mouse for a nose, a return key for a mouth
 * and a developer's desk on the hill of his hair.
 */
const FEATURES: Look[] = [
  ['lens', -0.182, 0.0, 0.235, 0, false, 0.15],
  ['lens', 0.2, 0.0, 0.235, 0, false, 0.15],
  ['brace', -0.2, 0.14, 0.33, 0.09, false, 0.17],
  ['brace', 0.215, 0.14, 0.33, -0.09, false, 0.17],
  ['mouse', 0.012, -0.12, 0.3, 0, false, 0.12],
  ['keyLt', -0.085, -0.268, 0.095, 0.2, false, 0.1],
  ['keyGt', 0.108, -0.268, 0.095, -0.2, false, 0.1],
  ['keyEnter', 0.012, -0.385, 0.29, 0, false, 0.12],
  ['keySemi', 0.005, -0.51, 0.17, 0.2, false, 0.08],
  ['keyBraces', -0.262, -0.18, 0.2, -0.3, false, 0.05],
  ['keyTags', 0.275, -0.18, 0.2, 0.2, false, 0.05],
  ['browser', 0.01, 0.255, 0.31, 0, false, 0.06],
  ['ram', -0.43, -0.04, 0.36, 1.35, false, 0.02],
  ['ram', 0.45, -0.04, 0.36, -1.35, false, 0.02],
  ['plane', 0.475, -0.27, 0.29, 0.06, false, 0.06],
  // The desk on the hill.
  ['laptop', 0.04, 0.73, 0.42, 0, false, 0.04],
  ['terminal', -0.2, 0.63, 0.33, 0.07, false, 0.16],
  ['cursor', 0.29, 0.62, 0.29, -0.06, false, 0.14],
  ['phone', -0.42, 0.46, 0.31, 0.14, false, 0.16],
  ['chip', 0.44, 0.44, 0.27, -0.14, false, 0.16],
  ['swatches', 0.07, 0.53, 0.36, 0, false, 0.18],
  ['floppy', -0.18, 0.41, 0.25, 0.08, false, 0.2],
  // His shoulders.
  ['server', -0.28, -0.98, 0.42, 0.05, false, 0.04],
  ['pennib', -0.05, -1.01, 0.34, -0.04, false, 0.05],
  ['bezier', 0.18, -0.99, 0.34, -0.08, false, 0.04],
  ['knob', 0.52, -0.93, 0.3, -0.2, false, 0.05],
  ['headphones', 0.34, -0.66, 0.46, -0.35, false, 0.09],
]

/** What fills the space between them: how often, how large, and whether it hangs or lies any way round. */
const FILL: Record<'hair' | 'face' | 'neck', { room: number; kinds: [Kind, share: number, size: number, hangs?: boolean][] }> = {
  hair: {
    room: 0.092,
    kinds: [
      // Coiled cables are his curls.
      ['cable', 24, 0.31, true], ['cableBrick', 9, 0.3, true], ['usb', 8, 0.28, true], ['switch', 9, 0.13], ['keyHash', 7, 0.14], ['keyArrow', 6, 0.14],
      ['keyTags', 4, 0.14], ['keySlash', 5, 0.13], ['keyTab', 5, 0.17], ['led', 6, 0.16], ['capacitor', 4, 0.16], ['chip', 4, 0.16], ['pin', 2, 0.18], ['pencil', 3, 0.34, true],
    ],
  },
  face: { room: 0.074, kinds: [['keyA', 10, 0.14], ['keyBraces', 9, 0.14], ['keySemi', 8, 0.14], ['keyLt', 5, 0.125], ['keyGt', 5, 0.125], ['switch', 3, 0.09]] },
  neck: { room: 0.115, kinds: [['capacitor', 6, 0.22], ['knob', 5, 0.2], ['keyShift', 4, 0.25], ['switch', 4, 0.18], ['usb', 4, 0.28, true], ['chip', 3, 0.2], ['led', 3, 0.2], ['keyEsc', 3, 0.17]] },
}
/** What looks the same in a mirror. Anything with letters on it must not be turned around. */
const MIRRORS = new Set<Kind>(['cable', 'cableBrick', 'usb', 'switch', 'led', 'plane', 'pin'])

const regionOf = ({ x, y, z }: THREE.Vector3): keyof typeof FILL =>
  y < -0.62 || (y < -0.46 && z < -0.05) ? 'neck' : y > 0.3 || (z < -0.3 && y > -0.46) || (Math.abs(x) > 0.36 && y > 0.03 && z < 0.08) ? 'hair' : 'face'

/** Gives every spot of his head to a thing. The features first, then the others as close as they fit. */
export function seatThings({ surface, sketch }: Parts, limit: number): Seat[] {
  const position = surface.getAttribute('position')
  const normal = surface.getAttribute('normal')
  const bake = surface.getAttribute('aBake')
  const front = surface.getAttribute('aFront')
  const random = seeded(17)
  const spots = [...new Set(sketch)].filter((v) => position.getY(v) > -1.12)
  const place = (v: number) => new THREE.Vector3(position.getX(v), position.getY(v), position.getZ(v))
  const facing = (v: number) => new THREE.Vector3(normal.getX(v), normal.getY(v), normal.getZ(v)).normalize()
  const spot = (v: number) => ({ point: place(v), normal: facing(v), front: front.getX(v), open: 0.45 + 0.55 * bake.getX(v) })

  const seats: Seat[] = FEATURES.map(([kind, x, y, size, turn = 0, flip = false, over = 0]) => {
    // The spot nearest to the visitor around this place.
    let [best, score] = [spots[0], Infinity]
    for (const v of spots) {
      const s = Math.hypot(position.getX(v) - x, position.getY(v) - y) - position.getZ(v) * 0.12
      if (s < score) [best, score] = [v, s]
    }
    const seat = { kind, size, turn, flip, over, ...spot(best), open: 1 }
    seat.point.x = x
    seat.point.y = y
    // It looks at the visitor and into the light, whichever way the stone behind it leans.
    seat.normal.set(-0.2, 0.15, 1.1).normalize()
    return seat
  })

  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[spots[i], spots[j]] = [spots[j], spots[i]]
  }
  for (const v of spots) {
    if (seats.length >= limit) break
    const at = place(v)
    const { room, kinds } = FILL[regionOf(at)]
    // Nothing may cover his eyes, and nothing disappears completely behind something else.
    if (seats.some((s) => s.point.distanceTo(at) < (s.over ? Math.max(room, s.size * 0.3) : room))) continue
    let pick = random() * kinds.reduce((sum, [, share]) => sum + share, 0)
    const [kind, , size, hangs] = kinds.find(([, share]) => (pick -= share) < 0) ?? kinds[0]
    // Cables hang down and fan out to the sides, like his curls. The rest lies as it fell.
    const turn = hangs ? Math.atan2(at.x * 1.5 + (random() - 0.5) * 0.7, 1) : (random() - 0.5) * 1.1
    const flip = random() < 0.5 && MIRRORS.has(kind)
    seats.push({ kind, turn, flip, size: size * (0.86 + random() * 0.28), over: 0, ...spot(v) })
  }
  return seats
}

/** One row of the collection on the wall, and its height in screens. */
const ROWS: [height: number, kinds: Kind[]][] = [
  [0.09, ['keyEsc', 'keyA', 'keyBraces', 'keyTags', 'keyArrow', 'keyHash', 'keySlash', 'keyLt', 'keyGt', 'keySemi']],
  [0.172, ['phone', 'cable', 'mouse', 'usb', 'pennib', 'cableBrick', 'capacitor', 'pencil', 'cursor']],
  [0.1, ['lens', 'knob', 'chip', 'floppy']],
  [0.14, ['browser', 'terminal', 'laptop', 'headphones']],
  [0.082, ['keyEnter', 'ram', 'keyShift', 'plane', 'brace', 'server', 'keyTab']],
  [0.115, ['bezier', 'pin', 'switch', 'swatches', 'led']],
  [0.07, ['switch', 'keyLt', 'keyGt']],
]
const ROWS_PHONE: typeof ROWS = [
  [0.058, ['keyEsc', 'keyA', 'keyBraces', 'keyTags', 'keyArrow']],
  [0.125, ['phone', 'cable', 'mouse', 'usb', 'pennib', 'cableBrick', 'pencil']],
  [0.058, ['lens', 'knob', 'chip', 'floppy']],
  [0.088, ['browser', 'terminal', 'laptop', 'headphones']],
  [0.05, ['keyEnter', 'ram', 'keyShift', 'plane']],
  [0.07, ['bezier', 'pin', 'swatches', 'switch']],
]
/** Air between two rows, in screens. */
const AIR = 0.014

export interface Slot {
  kind: Kind
  /** The middle of it, and its longer side. In pixels. */
  x: number
  y: number
  size: number
}

/**
 * Puts the collection in order: the same kind next to each other, in straight rows, like in a drawer of a museum.
 * It keeps clear of the words of the page. One seat in the third row stays free, for the dot.
 */
export function arrange(w: number, h: number, phone: boolean, words: { right: number; top: number; bottom: number }, floor: number) {
  const rows = phone ? ROWS_PHONE : ROWS
  const [top, bottom] = phone ? [70, floor - 20] : [76, h - 24]
  const margin = phone ? 20 : w * 0.0278
  const sum = rows.reduce((total, [height]) => total + height, 0) + AIR * (rows.length - 1)
  const scale = (bottom - top) / sum
  const slots: Slot[] = []
  let seat = { x: w / 2, y: h / 2, r: 12 }
  let y = top
  rows.forEach(([share, kinds], r) => {
    const tall = share * scale
    const beside = !phone && y + tall > words.top && y < words.bottom
    const from = beside ? words.right : margin
    const room = w - margin - from
    const air = tall * 0.24
    const line: { kind: Kind; width: number }[] = []
    let used = -air
    let next = r * 3
    // As many as fit. What is too wide for the rest of the row lets the next one try.
    for (let tried = 0; tried < kinds.length; next++) {
      const kind = kinds[next % kinds.length]
      const width = tall * aspect(kind)
      if (used + air + width > room) {
        tried++
        continue
      }
      tried = 0
      used += air + width
      line.push({ kind, width })
    }
    const spare = line.length > 1 ? (room - used) / (line.length - 1) : 0
    const free = r === 2 ? Math.floor(line.length * (phone ? 0.75 : 0.6)) : -1
    let x = from
    line.forEach(({ kind, width }, i) => {
      const middle = { x: x + width / 2, y: y + tall / 2 }
      if (i === free) seat = { ...middle, r: tall * 0.4 }
      else slots.push({ kind, ...middle, size: Math.max(width, tall) })
      x += width + air + spare
    })
    y += tall + AIR * scale
  })
  return { slots, seat }
}
