import { director } from './director'
import { dot } from './dot'
import { head, headTrack, type HeadState } from './head'
import { ink } from './ink'
import { loading } from './loading'
import { frame, jump } from './loop'
import { pointer } from './pointer'
import { stage } from './stage'
import { viewport } from './viewport'

/** Filled in by the canvas: renders the bust in a given state and returns a PNG. */
export const portrait: { take?: (state: Partial<HeadState>) => string } = {}

/** A handle for the test scripts. Only present in development or with `?debug` in the address. */
export function exposeDebug() {
  if (process.env.NODE_ENV === 'production' && !location.search.includes('debug')) return
  Object.assign(window, { __stage: { director, dot, head, headTrack, ink, loading, frame, jump, pointer, portrait, stage, viewport } })
}
