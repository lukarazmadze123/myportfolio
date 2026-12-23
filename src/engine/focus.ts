import { director } from './director'
import { jump } from './loop'

/** The link itself is what a pointer would hit there: it is on the screen, open and not covered. */
function seen(el: HTMLElement) {
  const b = el.getBoundingClientRect()
  const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
  return !!hit && (el === hit || el.contains(hit))
}

/**
 * Keyboard users walk from link to link. When the next one belongs to a moment
 * that is not on the screen, the story moves to that moment.
 */
export function startFocusGuide() {
  let keys = false
  const down = (e: KeyboardEvent) => {
    if (e.key === 'Tab') keys = true
  }
  const press = () => {
    keys = false
  }
  const follow = (e: FocusEvent) => {
    const el = e.target as HTMLElement
    const id = el.closest<HTMLElement>('[data-scene]')?.dataset.scene
    // Parts of the page that simply flow are brought into view by the browser.
    if (!keys || !id || !el.closest('.stage')) return
    const go = () => {
      const scene = director.scenes.get(id)
      if (scene && document.activeElement === el && !seen(el)) jump(director.at(id, scene.rest))
    }
    go()
    requestAnimationFrame(go)
  }
  addEventListener('keydown', down, true)
  addEventListener('pointerdown', press, true)
  addEventListener('focusin', follow)
  return () => {
    removeEventListener('keydown', down, true)
    removeEventListener('pointerdown', press, true)
    removeEventListener('focusin', follow)
  }
}
