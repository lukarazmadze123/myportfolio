import { director } from './director'
import { clamp, ease as eases, lerp, lerpSize, unlerp, type Ease } from './math'

export interface Pose {
  x: number
  y: number
  r: number
  /** Above the WebGL canvas and the scenes, or tucked behind David. */
  front: boolean
  /** Squash and stretch, along and across `rot`. */
  sx: number
  sy: number
  rot: number
}

export type PoseInput = { x: number; y: number; r: number } & Partial<Pose>

export interface DotMove {
  scene: string
  from: number
  to: number
  /** Where the dot arrives. Evaluated every frame, so it can cling to something that moves. */
  pose?: () => PoseInput
  /** Or a whole route. `path(0)` has to start where the previous move ended. */
  path?: (t: number) => PoseInput
  ease?: Ease
  /** Vertical easing when it differs from the horizontal one: falls, throws. */
  easeY?: Ease
  /** Bends the way there. Share of the distance, positive to the left of travel. */
  arc?: number
  /** Share of the move after which the dot changes between front and back. */
  swap?: number
}

type Compiled = DotMove & { a: number; b: number }

const full = (p: PoseInput): Pose => ({ front: true, sx: 1, sy: 1, rot: 0, ...p })

/**
 * The orange period. One element, one path: its pose is a function of the scroll position,
 * assembled from the moves each scene contributes.
 */
class Dot {
  pose: Pose = full({ x: -100, y: -100, r: 10 })
  /** Offsets the pose in time only: the loader, a header jump, a route change. */
  override: ((track: Pose) => Pose) | null = null

  private groups = new Map<string, DotMove[]>()
  private moves: Compiled[] = []
  private origin: (() => PoseInput) | null = null

  setOrigin(fn: () => PoseInput) {
    this.origin = fn
    return () => {
      if (this.origin === fn) this.origin = null
    }
  }

  contribute(scene: string, moves: DotMove[]) {
    this.groups.set(scene, moves)
    this.compile()
    return () => {
      if (this.groups.get(scene) !== moves) return
      this.groups.delete(scene)
      this.compile()
    }
  }

  compile() {
    this.moves = [...this.groups.values()]
      .flat()
      .map((m) => ({ ...m, a: director.at(m.scene, m.from), b: director.at(m.scene, m.to) }))
      .filter((m) => !Number.isNaN(m.a))
      .sort((p, q) => p.a - q.a)
  }

  /** Where the dot belongs at a scroll position. */
  sample(y: number): Pose | null {
    if (!this.origin) return null
    let index = -1
    while (index + 1 < this.moves.length && this.moves[index + 1].a <= y) index++
    if (index < 0) return full(this.origin())

    const move = this.moves[index]
    const t = unlerp(move.a, move.b, y)
    const shape = move.ease ?? eases.inOutSine
    if (move.path) return full(move.path(shape(t)))

    const target = full(move.pose!())
    if (t >= 1) return target
    const start = this.arrival(index - 1)
    return blend(start, target, t, move)
  }

  private arrival(index: number): Pose {
    if (index < 0) return full(this.origin!())
    const m = this.moves[index]
    return full(m.path ? m.path(1) : m.pose!())
  }

  update(y: number) {
    const track = this.sample(y)
    if (!track) return this.pose
    this.pose = this.override ? this.override(track) : track
    return this.pose
  }
}

export function blend(a: Pose, b: Pose, t: number, move: Pick<DotMove, 'ease' | 'easeY' | 'arc' | 'swap'> = {}): Pose {
  const shape = move.ease ?? eases.inOutSine
  const k = shape(t)
  const ky = move.easeY ? move.easeY(t) : k
  const dx = b.x - a.x
  const dy = b.y - a.y
  const bend = (move.arc ?? 0) * 4 * k * (1 - k)
  return {
    x: lerp(a.x, b.x, k) + dy * bend,
    y: lerp(a.y, b.y, ky) - dx * bend,
    r: lerpSize(a.r, b.r, k),
    front: clamp(t) < (move.swap ?? 0.5) ? a.front : b.front,
    sx: lerp(a.sx, b.sx, k),
    sy: lerp(a.sy, b.sy, k),
    rot: lerp(a.rot, b.rot, k),
  }
}

export const dot = new Dot()
