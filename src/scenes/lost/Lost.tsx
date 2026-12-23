'use client'

import Link from 'next/link'
import { useRef } from 'react'
import { NIGHT } from '@/engine/ink'
import { useStops } from '@/engine/useStops'
import css from './Lost.module.css'

/** A wrong address: the sentence is short, but it still gets its full stop. */
export function Lost() {
  const ref = useRef<HTMLElement>(null)
  useStops(ref, NIGHT)
  return (
    <main className={css.lost} ref={ref}>
      <h1 className={css.title}>
        Nothing{' '}
        <span className={css.whole}>
          here
          <span className="stop" data-stop aria-hidden="true" />
        </span>
      </h1>
      <div className={css.text}>
        <p>This address does not lead to a page. It may have a typo, or the page has moved.</p>
        <Link className="button" href="/">
          Go to the first page
        </Link>
      </div>
    </main>
  )
}
