import { gsap } from 'gsap'
import { SplitText } from 'gsap/SplitText'

gsap.registerPlugin(SplitText)

// Left and right differ on purpose: browsers shorten equal sides, and then GSAP has nothing to count between.
const HOME = { yPercent: 0, clipPath: 'inset(-20% -10% -20% -11%)' }

/** Where a line waits before it arrives: always behind an edge. Nothing on this site fades up out of thin air. */
const HIDDEN = {
  /** From below, like mountains behind a ridge. */
  rise: { yPercent: 140, clipPath: 'inset(-20% -10% 120% -11%)' },
  /** From above, set down one on top of the other. */
  fall: { yPercent: -140, clipPath: 'inset(120% -10% -20% -11%)' },
  /** From the left, as if somebody were typing. */
  print: { yPercent: 0, clipPath: 'inset(-20% 111% -20% -11%)' },
}
/** Leaves the way it was typed. */
const ERASED = { yPercent: 0, clipPath: 'inset(-20% -10% -20% 110%)' }

export type Manner = keyof typeof HIDDEN

interface Lines {
  /** Everything that arrives, from top to bottom. */
  parts: HTMLElement[]
  /** The one among them that runs over several lines. They arrive one by one, also after the window has changed. */
  text: HTMLElement
  manner?: Manner
  at: number
  leave?: number
}

/** Puts the arrival of a few lines of text on the timeline of a scene. */
export function bring(tl: gsap.core.Timeline, { parts, text, manner = 'rise', at, leave }: Lines) {
  const typed = manner === 'print'
  SplitText.create(text, {
    type: 'lines',
    autoSplit: true,
    // Whole lines stay readable as they are. A label on a paragraph would be against the rules.
    aria: 'none',
    onSplit(split: SplitText) {
      const lines = parts.flatMap((part) => (part === text ? (split.lines as HTMLElement[]) : part))
      if (manner === 'fall') lines.reverse()
      const arrival = gsap.timeline()
      lines.forEach((line, i) => {
        arrival.fromTo(line, HIDDEN[manner], { ...HOME, duration: typed ? 0.11 : 0.2, ease: typed ? 'none' : 'power3.out' }, i * (typed ? 0.075 : 0.04))
        if (leave === undefined) return
        arrival.fromTo(line, HOME, { ...ERASED, duration: 0.12, ease: 'none', immediateRender: false }, leave - at + i * 0.02)
      })
      tl.add(arrival, at)
      return arrival
    },
  })
}
