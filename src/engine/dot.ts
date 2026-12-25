import { director } from './director'
import { clamp, ease as eases, lerp, lerpSize, unlerp, type Ease } from './math'
import { viewport } from './viewport'

export interface Pose {
  x: number
  y: number
  r: number
  /** Above the WebGL canvas and the scenes, or tucked behind the bust. */
  front: boolean
  /** On its way between two pages: above everything, or the town would swallow it. */
  over?: boolean
  /** Squash and stretch, along and across `rot`. */
  sx: number
  sy: number
  rot: number
  /** 1 is the evening sun, 0 is brick. */
  hot?: number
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
  /** Its size may change earlier or later than its place. */
  easeR?: Ease
  /** Bends the way there. Share of the distance, positive to the left of travel. */
  arc?: number
  /** Share of the move after which the dot changes between front and back. */
  swap?: number
}

type Compiled = DotMove & { a: number; b: number }

const full = (p: PoseInput): Pose => ({ front: true, sx: 1, sy: 1, rot: 0, ...p })

/**
 * The red full stop. One element, one path: its pose is a function of the scroll position,
 * assembled from the moves each scene contributes.
 */
class Dot {
  pose: Pose = full({ x: -100, y: -100, r: 10 })
  /** Offsets the pose in time only: the loader, a header jump, a route change. */
  override: ((track: Pose, dt: number) => Pose) | null = null

  /** False until it has been somewhere on a page. */
  placed = false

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

  /** It has become the ground of the whole screen. */
  get floods() {
    const { x, y, r } = this.pose
    return Math.hypot(Math.max(x, viewport.w - x), Math.max(y, viewport.h - y)) < r + 2
  }

  update(y: number, dt = 0) {
    const track = this.sample(y)
    if (!track) return this.pose
    this.pose = this.override ? this.override(track, dt) : track
    this.placed = true
    return this.pose
  }

  /**
   * The page under it has changed: it flies from where it was to where it belongs now.
   * On a first visit there is no "was", so it drops in from above.
   */
  glide(seconds = 0.85, from: Pose | null = this.placed ? { ...this.pose } : null) {
    let time = 0
    const fly = (track: Pose, dt: number): Pose => {
      // Counts drawn frames, not the clock: when the browser is busy with the new page it waits instead of jumping.
      time += Math.min(dt, 1 / 40)
      const t = clamp(time / seconds)
      if (t >= 1) {
        if (this.override === fly) this.override = null
        return track
      }
      if (!from) return { ...track, y: lerp(-track.r * 2, track.y, eases.outBounce(t)) }
      // Unless it is going to be the ground everything stands on.
      const over = t < 0.62 && track.r < viewport.h * 0.3
      if (track.front) return { ...blend(from, track, t, { ease: eases.inOutCubic, arc: 0.12 }), over }
      // Its place is behind the bust. It gets there as a dot, slips behind him and only then grows.
      const ease = (k: number) => eases.inOutCubic(clamp(k / 0.7))
      const easeR = (k: number) => eases.inOutCubic(unlerp(0.5, 1, k))
      return { ...blend(from, track, t, { ease, easeR, arc: 0.12 }), over }
    }
    this.override = fly
  }
}

export function blend(a: Pose, b: Pose, t: number, move: Pick<DotMove, 'ease' | 'easeY' | 'easeR' | 'arc' | 'swap'> = {}): Pose {
  const shape = move.ease ?? eases.inOutSine
  const k = shape(t)
  const ky = move.easeY ? move.easeY(t) : k
  const dx = b.x - a.x
  const dy = b.y - a.y
  const bend = (move.arc ?? 0) * 4 * k * (1 - k)
  return {
    x: lerp(a.x, b.x, k) + dy * bend,
    y: lerp(a.y, b.y, ky) - dx * bend,
    r: lerpSize(a.r, b.r, move.easeR ? move.easeR(t) : k),
    front: clamp(t) < (move.swap ?? 0.5) ? a.front : b.front,
    sx: lerp(a.sx, b.sx, k),
    sy: lerp(a.sy, b.sy, k),
    rot: lerp(a.rot, b.rot, k),
    hot: lerp(a.hot ?? 0, b.hot ?? 0, k),
  }
}

export const dot = new Dot()
