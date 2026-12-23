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
  },
}

export function startPointer() {
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    pointer.tx = e.clientX / viewport.w
    pointer.ty = e.clientY / viewport.h
    pointer.target = 1
  }
  const leave = () => {
    pointer.target = 0
  }
  window.addEventListener('pointermove', move, { passive: true })
  document.documentElement.addEventListener('pointerleave', leave)
  return () => {
    window.removeEventListener('pointermove', move)
    document.documentElement.removeEventListener('pointerleave', leave)
  }
}
