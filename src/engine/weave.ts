/** One letter of the headline that stands among David's curls. */
export interface WovenLetter {
  char: string
  /** Origin on the baseline, in stage pixels, at the very start of the page. */
  x: number
  y: number
  /** Font size in pixels. */
  size: number
  /** Depth in head units. 0 is the middle of the head, the nearest curls reach about 0.55. */
  z: number
}

/**
 * The page sets the headline, WebGL redraws a few of its letters at a depth inside the hair.
 * Until the canvas is lit the HTML letters stand in for them, in exactly the same place.
 */
export const weave = {
  letters: [] as WovenLetter[],
  /** How well he stands among them, 0..1. Out of place, their shadows would only be stains on his face. */
  fit: 1,
  version: 0,
  /** True once WebGL has drawn them, so the HTML copies can step aside. */
  drawn: false,
  set(letters: WovenLetter[], fit = 1) {
    this.letters = letters
    this.fit = fit
    this.version++
  },
}
