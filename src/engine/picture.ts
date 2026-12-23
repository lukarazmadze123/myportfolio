import { loading } from './loading'
import { stir } from './loop'
import { composeAgain } from './still'

const idle = (fn: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(fn) : window.setTimeout(fn, 200))

/** Pictures that have arrived. On the way back from a case study they have to be there at once. */
const here = new Map<string, HTMLImageElement>()

/** A picture that a scene draws by itself. It waits until the first screen has everything it needs. */
export function loadPicture(src: string, draw: (image: HTMLImageElement) => void) {
  const known = here.get(src)
  if (known) {
    draw(known)
    composeAgain()
    return () => {}
  }
  let wanted = true
  const start = () => {
    if (!wanted || !loading.done) return
    stop()
    const image = new Image()
    image.src = src
    // Decoded beforehand, or the first frame that shows it would have to wait. Without the file the drawing stays.
    image.decode().then(
      () =>
        idle(() => {
          here.set(src, image)
          if (!wanted) return
          draw(image)
          stir()
          composeAgain()
        }),
      () => undefined,
    )
  }
  const stop = loading.subscribe(start)
  start()
  return () => {
    wanted = false
    stop()
  }
}
