import { stir } from './loop'

/**
 * The first time a new kind of shape is drawn, the graphics card has to prepare for it, and the picture
 * stops for a tenth of a second. So every scene plays its hardest moments once while the dot still fills:
 * complete and at full size, behind a black sheet that lies under the headline.
 */
interface Moment {
  play: () => void
  /** Seen through the circle of a wipe, which makes it a different picture for the graphics card. */
  opening?: boolean
}

interface Part {
  stages: HTMLElement[]
  moments: Moment[]
}

const parts = new Set<Part>()

/** A scene offers moments to rehearse. They must be free of traces: the next real frame sets everything again. */
export function rehearse(stages: HTMLElement[], moments: Moment[]) {
  const part = { stages, moments }
  parts.add(part)
  return () => void parts.delete(part)
}

const nextFrame = () => new Promise((done) => requestAnimationFrame(done))

export async function runRehearsal() {
  const sheet = document.createElement('div')
  sheet.className = 'sheet'
  document.body.append(sheet)
  for (const { stages, moments } of [...parts]) {
    for (const stage of stages) {
      // Carried here by a transform. Any other way the browser would call it a jumping layout.
      stage.style.transform = `translateY(${-stage.getBoundingClientRect().top}px)`
      stage.classList.add('rehearsing')
    }
    for (const { play, opening = false } of moments) {
      for (const stage of stages) stage.classList.toggle('opening', opening)
      play()
      await nextFrame()
    }
    await nextFrame()
    for (const stage of stages) {
      stage.classList.remove('rehearsing', 'opening')
      stage.style.transform = ''
    }
  }
  sheet.remove()
  stir()
}
