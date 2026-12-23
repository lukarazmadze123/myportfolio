import { director } from './director'

/** The colour of the header, which has to stay readable on every world it floats over. */
export const ink = {
  color: '',
  /** Changes to `color` once the page has passed `time` in a scene. */
  cues: new Map<string, { scene: string; time: number; color: string }>(),
  set(scene: string, time: number, color: string) {
    const key = `${scene}:${time}`
    this.cues.set(key, { scene, time, color })
    return () => void this.cues.delete(key)
  },
  update(y: number) {
    let best = -Infinity
    let color = ''
    for (const cue of this.cues.values()) {
      const at = director.at(cue.scene, cue.time)
      if (at <= y && at > best) {
        best = at
        color = cue.color
      }
    }
    this.color = color
  },
}
