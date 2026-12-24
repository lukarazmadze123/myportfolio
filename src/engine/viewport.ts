/** The story has two compositions. Which one is a matter of shape, not of pixels: a phone on its side gets the wide one. */
export const TALL = '(max-aspect-ratio: 1/1)'

/** One measured description of the screen, shared by everything that draws. */
export const viewport = {
  w: 1440,
  /** Height of a pinned stage (100lvh), which does not change when phone toolbars hide. */
  h: 900,
  /** Height of the parapet at the bottom of a phone, toolbars included. Nothing on a wide screen. */
  sill: 0,
  /** The tall composition. */
  mobile: false,
  /** The page stands still: every scene is a composed picture. The class on <html> says so. */
  still: false,
  touch: false,
}

let probe: HTMLElement | null = null
let sill: HTMLElement | null = null

export function measureViewport() {
  if (!probe) {
    const ruler = (height: string) => {
      const el = document.createElement('div')
      el.style.cssText = `position:fixed;top:0;left:0;width:0;height:${height};visibility:hidden;pointer-events:none`
      return document.documentElement.appendChild(el)
    }
    probe = ruler('100lvh')
    sill = ruler('var(--sill)')
  }
  viewport.w = document.documentElement.clientWidth
  viewport.h = probe.offsetHeight || window.innerHeight
  viewport.sill = sill!.offsetHeight
  viewport.mobile = window.matchMedia(TALL).matches
  viewport.touch = window.matchMedia('(hover: none)').matches
  viewport.still = !document.documentElement.classList.contains('motion')
  return viewport
}
