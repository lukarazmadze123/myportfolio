import { damp } from './math'
import { viewport } from './viewport'

/** Cursor position in screen fractions, raw and smoothed. */
export const pointer = {
  tx: 0.4,
  ty: 0.35,
  x: 0.4,
  y: 0.35,
  /** 0 until the visitor has really moved a mouse. Touch never raises it. */
  seen: 0,
  target: 0,
  update(dt: number) {
    this.x = damp(this.x, this.tx, 7, dt)
    this.y = damp(this.y, this.ty, 7, dt)
    this.seen = damp(this.seen, this.target, 3, dt)
    hand.near = damp(hand.near, hand.target, hand.target ? 14 : 6, dt)
  },
}

/** The hand that scatters things: the mouse, or a finger, also while it scrolls. In screen fractions, not smoothed. */
export const hand = { x: 0.5, y: 0.5, near: 0, target: 0 }

export function startPointer() {
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    pointer.tx = hand.x = e.clientX / viewport.w
    pointer.ty = hand.y = e.clientY / viewport.h
    pointer.target = hand.target = 1
  }
  const leave = () => {
    pointer.target = hand.target = 0
  }
  const touch = (e: TouchEvent) => {
    const finger = e.touches[0]
    if (!finger) return
    hand.x = finger.clientX / viewport.w
    hand.y = finger.clientY / viewport.h
    hand.target = 1
  }
  const lift = () => {
    hand.target = 0
  }
  const listening = { passive: true }
  window.addEventListener('pointermove', move, listening)
  document.documentElement.addEventListener('pointerleave', leave)
  window.addEventListener('touchstart', touch, listening)
  window.addEventListener('touchmove', touch, listening)
  window.addEventListener('touchend', lift, listening)
  window.addEventListener('touchcancel', lift, listening)
  return () => {
    window.removeEventListener('pointermove', move)
    document.documentElement.removeEventListener('pointerleave', leave)
    window.removeEventListener('touchstart', touch)
    window.removeEventListener('touchmove', touch)
    window.removeEventListener('touchend', lift)
    window.removeEventListener('touchcancel', lift)
  }
}
