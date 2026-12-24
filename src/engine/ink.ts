import { viewport } from './viewport'

/** Something the header can float over, and the colour that is readable on it. */
export interface Ground {
  paper: string
  ink: string
}
export const WALL: Ground = { paper: '#2c4a3f', ink: '#eef0e8' }
export const BRICK: Ground = { paper: '#b8412a', ink: '#eef0e8' }

/**
 * The colour of the header, which has to stay readable on everything it floats over.
 * Every frame the scenes say what they have put under it, from the bottom up. A wipe reaches one word
 * long before it reaches the next, so each has its own colour.
 */
export const ink = {
  /** Used where no scene has a say, as on the case studies. */
  base: WALL,
  /** The middle of every word of the header, in pixels. The header measures them. */
  words: [] as { x: number; y: number }[],
  colors: [] as string[],
  /** The browser's own bar above the page follows as soon as the whole top edge is covered. */
  bar: WALL.paper,
  begin() {
    this.colors = this.words.map(() => this.base.ink)
    this.bar = this.base.paper
  },
  /** From here on this is the ground: everywhere, or inside a circle. */
  cover(ground: Ground, circle?: { x: number; y: number; r: number }) {
    const inside = (x: number, y: number) => !circle || Math.hypot(x - circle.x, y - circle.y) < circle.r
    this.words.forEach(({ x, y }, i) => {
      if (inside(x, y)) this.colors[i] = ground.ink
    })
    if (inside(0, 0) && inside(viewport.w, 0)) this.bar = ground.paper
  },
}
