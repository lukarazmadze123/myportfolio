import { viewport } from './viewport'

/** Where the two halves of the header are, near enough. */
const spot = {
  name: () => ({ x: viewport.mobile ? 44 : 84, y: 26 }),
  nav: () => ({ x: viewport.w - (viewport.mobile ? 112 : 150), y: 26 }),
}

/** Something the header can float over, and the colour that is readable on it. */
export interface Ground {
  paper: string
  ink: string
}
export const NIGHT: Ground = { paper: '#060505', ink: '#efe8dc' }
export const ORANGE: Ground = { paper: '#ff5a12', ink: '#060505' }

/**
 * The colour of the header, which has to stay readable on everything it floats over.
 * Every frame the scenes say what they have put under it, from the bottom up. A wipe can reach
 * the navigation long before it reaches the name, so each half has its own colour.
 */
export const ink = {
  /** Used where no scene has a say, as on the case studies. */
  base: NIGHT,
  name: NIGHT.ink,
  nav: NIGHT.ink,
  /** The browser's own bar above the page follows as soon as the whole top edge is covered. */
  bar: NIGHT.paper,
  begin() {
    this.name = this.nav = this.base.ink
    this.bar = this.base.paper
  },
  /** From here on this is the ground: everywhere, or inside a circle. */
  cover(ground: Ground, circle?: { x: number; y: number; r: number }) {
    const inside = (x: number, y: number) => !circle || Math.hypot(x - circle.x, y - circle.y) < circle.r
    for (const part of ['name', 'nav'] as const) {
      const { x, y } = spot[part]()
      if (inside(x, y)) this[part] = ground.ink
    }
    if (inside(0, 0) && inside(viewport.w, 0)) this.bar = ground.paper
  },
}
