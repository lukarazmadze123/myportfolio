function askHere() {
  const gl = document.createElement('canvas').getContext('webgl2')
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!gl
}
/** The same question, as the text of a script. */
const QUESTION = `
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  postMessage(!!gl)
`

/**
 * Whether this machine can show the bust at all. The first question wakes the graphics card up, which can take
 * a third of a second, so a worker asks it and the page stays awake. Only its "no" is checked again here:
 * some browsers have WebGL on the page and not in workers.
 */
export function canDraw(): Promise<boolean> {
  if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return Promise.resolve(askHere())
  return new Promise((done) => {
    const address = URL.createObjectURL(new Blob([QUESTION], { type: 'text/javascript' }))
    const worker = new Worker(address)
    const answer = (yes: boolean) => {
      worker.terminate()
      URL.revokeObjectURL(address)
      done(yes || askHere())
    }
    worker.onmessage = ({ data }: MessageEvent<boolean>) => answer(data)
    worker.onerror = () => answer(false)
  })
}
