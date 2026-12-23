/**
 * The first time a new kind of shape is drawn, the graphics card has to prepare for it, and the picture
 * stops for a tenth of a second. So every scene plays its hardest moments once while the curtain is still
 * down: at full size, but seen through a slit of two pixels, once across the scene and once down along its text.
 */
interface Part {
  stages: HTMLElement[]
  moments: (() => void)[]
}

const parts = new Set<Part>()

/** A scene offers moments to rehearse. They must be free of traces: the next real frame sets everything again. */
export function rehearse(stages: HTMLElement[], moments: (() => void)[]) {
  const part = { stages, moments }
  parts.add(part)
  return () => void parts.delete(part)
}

const nextFrame = () => new Promise((done) => requestAnimationFrame(done))

export async function runRehearsal() {
  for (const { stages, moments } of [...parts]) {
    for (const slit of ['across', 'down']) {
      for (const stage of stages) stage.classList.add('keyhole', slit)
      for (const play of moments) {
        play()
        await nextFrame()
      }
      await nextFrame()
      for (const stage of stages) stage.classList.remove('keyhole', slit)
    }
  }
}
