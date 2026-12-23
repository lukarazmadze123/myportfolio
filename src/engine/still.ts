import type { PoseInput } from './dot'
import { measureViewport } from './viewport'

/**
 * Reduced motion: draws one composed moment of a scene, with the dot at rest in it,
 * and again only when the window changes size.
 */
export function composeStill(el: HTMLElement, draw: () => void, pose?: () => PoseInput) {
  const stage = el.querySelector<HTMLElement>('.stage')!
  const mark = document.createElement('div')
  mark.className = 'still-dot'
  mark.setAttribute('aria-hidden', 'true')
  if (pose) stage.appendChild(mark)
  const compose = () => {
    measureViewport()
    draw()
    if (!pose) return
    const { x, y, r } = pose()
    mark.style.cssText = `left:${x - r}px;top:${y - r}px;width:${r * 2}px;height:${r * 2}px`
  }
  compose()
  window.addEventListener('resize', compose)
  return () => {
    window.removeEventListener('resize', compose)
    mark.remove()
  }
}
