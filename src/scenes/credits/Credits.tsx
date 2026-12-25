'use client'

import Link from 'next/link'
import { useRef } from 'react'
import { DATA, MATERIALS, type Credit } from '@/content/credits'
import { WALL } from '@/engine/ink'
import { useStops } from '@/engine/useStops'
import css from './Credits.module.css'

/** A heading that the dot finishes. */
function Heading({ level: Tag, children }: { level: 'h1' | 'h2'; children: string }) {
  const cut = children.lastIndexOf(' ') + 1
  return (
    <Tag>
      {children.slice(0, cut)}
      <span className={css.whole}>
        {children.slice(cut)}
        <span className="stop" data-stop aria-hidden="true" />
      </span>
    </Tag>
  )
}

function List({ items }: { items: Credit[] }) {
  return (
    <ul className={css.list}>
      {items.map(({ what, title, author, licence, licenceUrl, source }) => (
        <li key={source + what}>
          <span className={css.what}>{what}</span>
          <a href={source} target="_blank" rel="noopener">
            {title}
          </a>
          <span>{author}</span>
          {licenceUrl ? (
            <a href={licenceUrl} target="_blank" rel="noopener license">
              {licence}
            </a>
          ) : (
            <span>{licence}</span>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Everybody whose work is in this site. */
export function Credits() {
  const ref = useRef<HTMLElement>(null)
  useStops(ref, WALL)
  return (
    <main className={css.credits} ref={ref}>
      <header className={css.top}>
        <Heading level="h1">Credits</Heading>
        <p>
          The map of the road, the evening over Tbilisi and the things on the bust’s head are built and rendered in Blender. These are the open
          data, models and type they are made with.
        </p>
      </header>
      <section>
        <Heading level="h2">The map and the city</Heading>
        <List items={DATA} />
      </section>
      <section>
        <Heading level="h2">The bust and the wall</Heading>
        <List items={MATERIALS} />
      </section>
      <section>
        <Heading level="h2">Type</Heading>
        <div className={css.text}>
          <p>
            The titles are set in Dachi The Lynx by Mariam Chachanidze, from{' '}
            <a href="https://typeface.ge/en/font/Dachi+The+Lynx" target="_blank" rel="noopener">
              typeface.ge
            </a>
            . The small text is set in Cherry Cream Soda, Spicy Rice, Holtwood One SC and Iceberg, and Georgian in Noto Sans Georgian, all from{' '}
            <a href="https://fonts.google.com" target="_blank" rel="noopener">
              Google Fonts
            </a>
            .
          </p>
        </div>
      </section>
      <Link className="button" href="/">
        Go to the first page
      </Link>
    </main>
  )
}
