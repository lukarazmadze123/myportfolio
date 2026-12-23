import type { MouseEvent } from 'react'
import { director } from './director'
import { dot } from './dot'
import { jump } from './loop'
import { viewport } from './viewport'

/** "work" is a group of scenes: it means the first project. */
export function resolveScene(id: string) {
  if (director.has(id)) return id
  for (const key of director.scenes.keys()) if (key.startsWith(`${id}-`)) return key
  return null
}

type TransitionDocument = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } }

let busy = false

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
  if (viewport.reduced) {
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
  const from = dot.pose
  const root = document.documentElement
  root.style.setProperty('--jump-x', `${from.x}px`)
  root.style.setProperty('--jump-y', `${from.y}px`)
  root.style.setProperty('--jump-r', `${Math.hypot(Math.max(from.x, viewport.w - from.x), Math.max(from.y, viewport.h - from.y)) + 20}px`)
  root.classList.add('jumping')
  busy = true
  void doc
    .startViewTransition(go)
    .finished.catch(() => undefined)
    .finally(() => {
      busy = false
      root.classList.remove('jumping')
    })
  focusScene(target.el)
}

/** Keyboard users continue from the scene they jumped to. */
function focusScene(el: HTMLElement) {
  el.setAttribute('tabindex', '-1')
  el.focus({ preventScroll: true })
}
