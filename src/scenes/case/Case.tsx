'use client'

import Link from 'next/link'
import { useRef, ViewTransition } from 'react'
import { Print } from '@/components/Print'
import { isTodo, worldVars, type Project, type Todo } from '@/content/projects'
import { useStops } from '@/engine/useStops'
import css from './Case.module.css'

/** Long names are set smaller. The number is the size of the type in vw. */
const sizeOf = (name: string) => (name.length <= 8 ? 25 : name.length <= 14 ? 14.6 : 11.2)
const sizeOnPhone = (name: string) => (name.length <= 8 ? 24.5 : name.length <= 14 ? 22 : 16.4)

/** The name of a project with the dot as its full stop, which never stands on a line of its own. */
function Name({ children }: { children: string }) {
  const cut = children.lastIndexOf(' ') + 1
  return (
    <>
      {children.slice(0, cut)}
      <span className={css.whole}>
        {children.slice(cut)}
        <span className="stop" data-stop aria-hidden="true" />
      </span>
    </>
  )
}

/** What only Luka knows is a note in development and nothing at all for visitors. */
function Text({ parts }: { parts: (string | Todo)[] }) {
  return parts.map((part, i) => {
    if (!isTodo(part)) return <p key={i}>{part}</p>
    return process.env.NODE_ENV === 'production' ? null : (
      <p key={i} className={css.todo}>
        TODO, only visible in development: {part.todo}
      </p>
    )
  })
}

export function Case({ project, next }: { project: Project; next: Project }) {
  const ref = useRef<HTMLElement>(null)
  useStops(ref, project.world)
  const { problem, work, result } = project.study
  const [first, ...others] = project.screens

  return (
    <main className={css.page} ref={ref}>
      <noscript>
        <style>{`[data-header] { color: ${project.world.ink} }`}</style>
      </noscript>
      <article className={css.case} style={worldVars(project)}>
        <div className={css.hero}>
          <div className={css.facts}>
            <p className={css.summary}>{project.summary}</p>
            <p className={css.role}>{project.role}</p>
            {typeof project.url === 'string' && (
              <a className="link" href={project.url} target="_blank" rel="noopener">
                Visit the site
              </a>
            )}
          </div>
          <ViewTransition name={`name-${project.slug}`} share="morph" default="none">
            <h1 className={css.name} style={{ '--size': sizeOf(project.name), '--size-m': sizeOnPhone(project.name) } as React.CSSProperties}>
              <Name>{project.name}</Name>
            </h1>
          </ViewTransition>
        </div>

        {first && (
          <figure className={css.first}>
            <Print project={project} screen={first} look={1} eager />
          </figure>
        )}

        <section className={css.part}>
          <h2>
            <Name>The problem</Name>
          </h2>
          <div className={css.text}>
            <Text parts={problem} />
          </div>
        </section>

        <section className={css.part}>
          <h2>
            <Name>What I did</Name>
          </h2>
          <div className={css.text}>
            <Text parts={work} />
          </div>
        </section>

        {others.length > 0 && (
          <div className={css.others}>
            {others.map((screen, i) => (
              <figure key={screen.title}>
                <Print project={project} screen={screen} look={i % 2 ? 0 : 2} />
              </figure>
            ))}
          </div>
        )}

        <section className={css.part}>
          <h2>
            <Name>The result</Name>
          </h2>
          <div className={css.text}>
            <Text parts={result} />
          </div>
        </section>
      </article>

      <Link className={css.next} href={`/work/${next.slug}`} style={worldVars(next)} data-ink={next.world.ink} data-paper={next.world.paper}>
        <span className={css.label}>Next project</span>
        <ViewTransition name={`name-${next.slug}`} share="morph" default="none">
          <h2 className={css.name} style={{ '--size': sizeOf(next.name), '--size-m': sizeOnPhone(next.name) } as React.CSSProperties}>
            <Name>{next.name}</Name>
          </h2>
        </ViewTransition>
      </Link>
    </main>
  )
}
