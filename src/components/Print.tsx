import type { CSSProperties } from 'react'
import type { Project, Screen } from '@/content/projects'
import css from './Print.module.css'

/** Roughly how wide a letter of the display type is, in ems. Georgian comes from another font and is wider. */
const letter = (c: string) =>
  /[\u10a0-\u10ff]/.test(c) ? 0.8 : /[ijlft.,’]/.test(c) ? 0.29 : /[mwMW]/.test(c) ? 0.78 : /[A-Z]/.test(c) ? 0.64 : 0.48

/** The largest type at which a text still fits on its page. All lengths are hundredths of the page's width. */
function fit(text: string, height: number) {
  const words = text.split(' ').map((word) => [...word].reduce((sum, c) => sum + letter(c), 0))
  const longest = Math.max(...words)
  let size = height * 0.5
  for (; size > 4; size -= 0.25) {
    const room = 91 / size
    let lines = 1
    let x = 0
    for (const word of words) {
      if (x + word > room) {
        lines++
        x = 0
      }
      x += word + 0.25
    }
    if (longest < room && lines * size * 0.94 < height - 21) break
  }
  return size
}

/**
 * A screenshot. Until there is one: a page of type that says what will be on it, in the colours of its world.
 * Fills its parent, which has to be positioned and have `container-type: size`.
 */
export function Print({ project, screen, look = 0, eager = false }: { project: Project; screen: Screen; look?: number; eager?: boolean }) {
  if (screen.src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img className={css.shot} src={`/projects/${project.slug}/${screen.src}`} alt={screen.alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />
    )
  }
  const words = screen.words ?? screen.title
  return (
    <div
      className={css.blank}
      data-look={look % 3}
      role="img"
      aria-label={`${screen.alt}, picture to follow`}
      style={{ '--wide': fit(words, 62.5), '--tall': fit(words, 120) } as CSSProperties}
    >
      <p>
        <span>{project.name}</span>
        {screen.words && <span>{screen.title}</span>}
      </p>
      <strong>{words}</strong>
    </div>
  )
}
