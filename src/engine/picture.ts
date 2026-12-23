import { loading } from './loading'
import { composeAgain } from './still'

const idle = (fn: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(fn) : window.setTimeout(fn, 200))

/** A screenshot that a scene draws by itself. It waits until the first screen has everything it needs. */
export function loadPicture(src: string, use: (image: HTMLImageElement) => void) {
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
          if (!wanted) return
          use(image)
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
