import { viewport } from './viewport'

/** Where the two halves of the header are, near enough. */
const spot = {
  name: () => ({ x: viewport.mobile ? 44 : 84, y: 26 }),
  nav: () => ({ x: viewport.w - (viewport.mobile ? 112 : 150), y: 26 }),
}

/**
 * The colour of the header, which has to stay readable on everything it floats over.
 * Every frame the scenes say what they have put under it, from the bottom up. A wipe can reach
 * the navigation long before it reaches the name, so each half has its own colour.
 */
export const ink = {
  /** Used where no scene has a say: the case studies. Empty means ivory. */
  base: '',
  name: '',
  nav: '',
  begin() {
    this.name = this.nav = this.base
  },
  /** From here on `color` is the readable one: everywhere, or inside a circle. */
  cover(color: string, circle?: { x: number; y: number; r: number }) {
    for (const part of ['name', 'nav'] as const) {
      const { x, y } = spot[part]()
      if (!circle || Math.hypot(x - circle.x, y - circle.y) < circle.r) this[part] = color
    }
  },
}
