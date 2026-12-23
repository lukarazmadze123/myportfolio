import { viewport } from './viewport'

type Listener = () => void

/** What the dot shows while it fills up. Weighted by how long each part really takes. */
class Loading {
  private parts = { fonts: 0, scenes: 0, code: 0, model: 0, gpu: 0 }
  private weights = { fonts: 0.1, scenes: 0.1, code: 0.2, model: 0.45, gpu: 0.15 }
  private listeners = new Set<Listener>()
  /** Set when there is no 3D to wait for: no WebGL, or the model failed. */
  failed = false

  get progress() {
    if (viewport.still || this.failed) return 1
    let sum = 0
    for (const key of Object.keys(this.parts) as (keyof typeof this.parts)[]) sum += this.parts[key] * this.weights[key]
    return sum
  }

  get done() {
    return this.failed || this.progress > 0.999
  }

  set(part: keyof Loading['parts'], value: number) {
    this.parts[part] = Math.max(this.parts[part], value)
    this.emit()
  }

  fail() {
    this.failed = true
    this.emit()
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  private emit() {
    for (const fn of this.listeners) fn()
  }
}

export const loading = new Loading()
