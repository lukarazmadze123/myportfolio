import type { Project, Screen } from '@/content/projects'
import css from './Print.module.css'

/**
 * A screenshot. Until there is one: a page that says what will be on it, in the colours of its world.
 * Fills its parent, which has to be positioned and have `container-type: inline-size`.
 */
export function Print({ project, screen, look = 0, eager = false }: { project: Project; screen: Screen; look?: number; eager?: boolean }) {
  if (screen.src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img className={css.shot} src={`/projects/${project.slug}/${screen.src}`} alt={screen.alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />
    )
  }
  return (
    <div className={css.blank} data-look={look % 3} role="img" aria-label={`${screen.alt}, picture to follow`}>
      <span>{project.name}</span>
      <strong>{screen.title}</strong>
    </div>
  )
}
