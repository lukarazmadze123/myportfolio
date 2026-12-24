import type { PoseInput } from './dot'
import { measureViewport } from './viewport'

/** Something that belongs in a composed picture has arrived late. */
export const composeAgain = () => window.dispatchEvent(new Event('compose'))

/**
 * The page stands still: draws one composed moment of a scene, with the dot at rest in it,
 * and again only when the window changes size or a picture arrives.
 */
export function composeStill(el: HTMLElement, draw: () => void, pose?: () => PoseInput) {
  const stage = el.querySelector<HTMLElement>('[data-ground]') ?? el.querySelector<HTMLElement>('.stage')!
  const mark = document.createElement('div')
  mark.className = 'still-dot'
  mark.setAttribute('aria-hidden', 'true')
  if (pose) stage.appendChild(mark)
  const compose = () => {
    measureViewport()
    draw()
    if (!pose) return
    const { x, y, r, hot = 0 } = pose()
    mark.style.cssText = `left:${x - r}px;top:${y - r}px;width:${r * 2}px;height:${r * 2}px;--hot:${hot * 100}%`
  }
  compose()
  // Text that the picture refers to may still change its type.
  void document.fonts.ready.then(compose)
  window.addEventListener('resize', compose)
  window.addEventListener('compose', compose)
  return () => {
    window.removeEventListener('resize', compose)
    window.removeEventListener('compose', compose)
    mark.remove()
  }
}
