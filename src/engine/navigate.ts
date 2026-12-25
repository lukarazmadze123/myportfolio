import type { MouseEvent } from 'react'
import { director } from './director'
import { dot, type Pose } from './dot'
import { jump } from './loop'
import { resolveScene } from './scenes'
import { headIsOn } from './stage'
import { viewport } from './viewport'

type TransitionDocument = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } }

let busy = false

/** Whatever comes next, a scene or a page, opens as a circle around the place where the dot is now. */
export function aim({ x, y, r }: Pose = dot.pose) {
  const far = Math.hypot(Math.max(x, viewport.w - x), Math.max(y, viewport.h - y)) + 20
  const { style } = document.documentElement
  style.setProperty('--jump-x', `${x}px`)
  style.setProperty('--jump-y', `${y}px`)
  style.setProperty('--jump-from', `${r}px`)
  style.setProperty('--jump-r', `${far}px`)
}

/** How the next scene arrives depends on what the dot is in it. For the classes see "jumps" in globals.css. */
export function cast(on: boolean) {
  const { classList } = document.documentElement
  // The ground: both open as one, or it would cover the text on it.
  classList.toggle('flooded', on && dot.floods)
  // The disc behind the bust, the sun behind the town.
  classList.toggle('tucked', on && !dot.pose.front && headIsOn())
  classList.toggle('sunlit', on && director.current()?.id === 'about')
}

/**
 * Jumps straight to a scene. The new scene opens as a circle from wherever the dot is,
 * and the dot itself glides to its new place, so even a jump is one unbroken path.
 */
export function goTo(id: string, event?: MouseEvent) {
  const scene = resolveScene(id)
  if (!scene) return
  const target = director.scenes.get(scene)!
  event?.preventDefault()
  history.replaceState(history.state, '', id === 'opening' ? location.pathname : `#${id}`)
  if (viewport.still) {
    target.el.scrollIntoView()
    focusScene(target.el)
    return
  }
  const y = director.at(scene, target.rest)
  const go = () => jump(y)
  const doc = document as TransitionDocument
  if (!doc.startViewTransition || busy || Math.abs(y - director.y) < viewport.h * 0.5) {
    go()
    focusScene(target.el)
    return
  }
  const root = document.documentElement
  aim()
  root.classList.add('jumping')
  root.classList.toggle('grounded', dot.floods)
  busy = true
  void doc
    .startViewTransition(() => {
      root.classList.remove('grounded')
      go()
      cast(true)
    })
    .finished.catch(() => undefined)
    .finally(() => {
      busy = false
      root.classList.remove('jumping')
      cast(false)
    })
  focusScene(target.el)
}

/** Keyboard users continue from the scene they jumped to. */
function focusScene(el: HTMLElement) {
  el.setAttribute('tabindex', '-1')
  el.focus({ preventScroll: true })
}
