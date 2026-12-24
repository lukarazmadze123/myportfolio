import { clamp } from './math'
import { viewport } from './viewport'

export interface Scene {
  id: string
  el: HTMLElement
  /** Authored length in screens. Phones scroll less for the same story, so cues are always written in this unit. */
  len: number
  /** The moment, in authored screens, where the scene reads best. Header links land here. */
  rest: number
  /** Pixels before its start from which the header already counts it as current. */
  lead: number
  start: number
  end: number
}

/** A moment of the story. Unlike a scroll position it stays the same when the window, and every scene with it, changes its size. */
export interface Place {
  id: string
  /** In authored screens. */
  time: number
}

/**
 * Knows where every scene sits on the page and translates between
 * "0.8 screens into the disciplines" and scroll pixels.
 */
class Director {
  readonly scenes = new Map<string, Scene>()
  y = 0
  private listeners = new Set<() => void>()

  register(id: string, el: HTMLElement, len: number, rest: number, lead = 0) {
    const scene: Scene = { id, el, len, rest, lead, start: 0, end: 1 }
    this.scenes.set(id, scene)
    return () => {
      if (this.scenes.get(id) === scene) this.scenes.delete(id)
    }
  }

  measure() {
    const y = window.scrollY
    const limit = document.documentElement.scrollHeight - window.innerHeight
    for (const scene of this.scenes.values()) {
      scene.start = scene.el.getBoundingClientRect().top + y
      scene.end = Math.max(scene.start + 1, Math.min(limit, scene.start + scene.el.offsetHeight - viewport.h))
    }
    for (const fn of this.listeners) fn()
  }

  /** Runs after every measurement, for tracks that turn cues into pixels. */
  onMeasure(fn: () => void) {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  has(id: string) {
    return this.scenes.has(id)
  }

  /** Scroll position of a cue. */
  at(id: string, time: number) {
    const s = this.scenes.get(id)
    if (!s) return Number.NaN
    return s.start + (time / s.len) * (s.end - s.start)
  }

  /** Current time inside a scene, in authored screens. */
  time(id: string, y = this.y) {
    const s = this.scenes.get(id)
    if (!s) return 0
    return clamp((y - s.start) / (s.end - s.start)) * s.len
  }

  /** Where the visitor is: the scene that began last, and how far it has come. */
  place(): Place | undefined {
    let last: Scene | undefined
    for (const s of this.scenes.values()) if (this.y >= s.start - 1 && (!last || s.start >= last.start)) last = s
    return last && { id: last.id, time: this.time(last.id) }
  }

  inside(id: string, margin = 0) {
    const s = this.scenes.get(id)
    return !!s && this.y >= s.start - margin && this.y <= s.end + margin
  }

  /** The scene whose content currently fills the screen. */
  current() {
    let hit: Scene | null = null
    for (const s of this.scenes.values()) if (this.y >= s.start - s.lead - 1 && (!hit || s.start >= hit.start)) hit = s
    return hit
  }
}

export const director = new Director()
