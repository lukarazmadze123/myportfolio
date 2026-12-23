'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { nav } from '@/config/site'
import { director } from '@/engine/director'
import { ink } from '@/engine/ink'
import { onTick } from '@/engine/loop'
import { goTo } from '@/engine/navigate'
import css from './Header.module.css'

export function Header() {
  const home = usePathname() === '/'
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const header = ref.current!
    const items = [...header.querySelectorAll<HTMLElement>('[data-nav]')]
    let active: string | undefined
    let color = ''
    return onTick('dom', () => {
      if (color !== ink.color) header.style.color = color = ink.color
      const now = home ? director.current()?.id : undefined
      if (now === active) return
      active = now
      for (const item of items) {
        const on = !!now && (now === item.dataset.nav || now.startsWith(`${item.dataset.nav}-`))
        if (on) item.setAttribute('aria-current', 'true')
        else item.removeAttribute('aria-current')
      }
    })
  }, [home])

  return (
    <header className={css.header} ref={ref} data-header>
      <Link href="/" className={css.name} onClick={(e) => home && goTo('opening', e)}>
        Luka<span className={css.surname}> Razmadze</span>
      </Link>
      <nav aria-label="Main">
        <ul className={css.list}>
          {nav.map(({ label, scene }) => (
            <li key={scene}>
              <Link href={`/#${scene}`} className={css.item} data-nav={scene} scroll={false} onClick={(e) => home && goTo(scene, e)}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  )
}
