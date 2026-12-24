import { director } from './director'
import { ease as eases, lerp, unlerp, type Ease } from './math'

export interface Cue<S> {
  scene: string
  from: number
  to: number
  /** A function is asked again whenever the screen is measured. */
  set: { [K in keyof S]?: number | (() => number) }
  ease?: Ease
}

interface Move {
  from: number
  to: number
  value: number
  ease: Ease
}

/**
 * A set of numbers driven by scroll and nothing else. Because the state is a pure
 * function of the position, jumping around or scrolling back can never leave it stuck.
 */
export class Track<S extends Record<string, number>> {
  readonly state: S
  private lanes = new Map<keyof S, Move[]>()
  private groups = new Map<string, Cue<S>[]>()

  constructor(private initial: S) {
    this.state = { ...initial }
  }

  /** The state before the first cue. Differs between wide and narrow screens. */
  setInitial(initial: S) {
    this.initial = initial
  }

  /** Each scene adds the changes that happen while it is on. */
  contribute(scene: string, cues: Cue<S>[]) {
    this.groups.set(scene, cues)
    this.compile()
    return () => {
      if (this.groups.get(scene) !== cues) return
      this.groups.delete(scene)
      this.compile()
    }
  }

  compile() {
    this.lanes.clear()
    for (const cue of [...this.groups.values()].flat()) {
      const from = director.at(cue.scene, cue.from)
      const to = director.at(cue.scene, cue.to)
      if (Number.isNaN(from)) continue
      for (const key of Object.keys(cue.set) as (keyof S)[]) {
        const lane = this.lanes.get(key) ?? []
        const value = cue.set[key] as number | (() => number)
        lane.push({ from, to, value: typeof value === 'function' ? value() : value, ease: cue.ease ?? eases.inOutSine })
        this.lanes.set(key, lane)
      }
    }
    for (const lane of this.lanes.values()) lane.sort((a, b) => a.from - b.from)
  }

  update(y: number) {
    for (const key in this.initial) {
      let value: number = this.initial[key]
      const lane = this.lanes.get(key)
      if (lane) {
        for (const move of lane) {
          if (y < move.from) break
          value = lerp(value, move.value, move.ease(unlerp(move.from, move.to, y)))
        }
      }
      ;(this.state as Record<string, number>)[key] = value
    }
    return this.state
  }
}
