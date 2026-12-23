import { director } from './director'
import { dot } from './dot'
import { head, headTrack } from './head'
import { loading } from './loading'
import { frame, jump } from './loop'
import { pointer } from './pointer'
import { stage } from './stage'
import { viewport } from './viewport'

/** A handle for the test scripts. Only present in development or with `?debug` in the address. */
export function exposeDebug() {
  if (process.env.NODE_ENV === 'production' && !location.search.includes('debug')) return
  Object.assign(window, { __stage: { director, dot, head, headTrack, loading, frame, jump, pointer, stage, viewport } })
}
