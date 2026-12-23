'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLayoutEffect, useRef } from 'react'
import { nav } from '@/config/site'
import { director } from '@/engine/director'
import { ink } from '@/engine/ink'
import { onTick } from '@/engine/loop'
import { goTo } from '@/engine/navigate'
import css from './Header.module.css'

export function Header() {
  const home = usePathname() === '/'
  const ref = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const header = ref.current!
    const items = [...header.querySelectorAll<HTMLElement>('[data-nav]')]
    const [name, list] = [header.querySelector<HTMLElement>('[data-name]')!, header.querySelector<HTMLElement>('nav')!]
    // Unknown at first: after a change of page the colours of the last one are still on.
    const shown: { name?: string; nav?: string } = {}
    let active: string | undefined
    let bar: HTMLMetaElement | null = null
    return onTick('header', () => {
      if (shown.name !== ink.name) name.style.color = shown.name = ink.name
      if (shown.nav !== ink.nav) list.style.color = shown.nav = ink.nav
      if (!bar?.isConnected) bar = document.querySelector('meta[name="theme-color"]')
      if (bar && bar.content !== ink.bar) bar.content = ink.bar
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
      <Link href="/" className={css.name} data-name onClick={(e) => home && goTo('opening', e)}>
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
