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
    const words = [header.querySelector<HTMLElement>('[data-name]')!, ...items]
    // Unknown at first: after a change of page the colours of the last one are still on.
    const shown: string[] = []
    let active: string | undefined
    let bar: HTMLMetaElement | null = null
    const measure = () => {
      ink.words = words.map((word) => {
        const { left, top, width, height } = word.getBoundingClientRect()
        return { x: left + width / 2, y: top + height / 2 }
      })
    }
    measure()
    void document.fonts.ready.then(measure)
    const unwatch = director.onMeasure(measure)
    const untick = onTick('header', () => {
      ink.colors.forEach((color, i) => {
        if (shown[i] !== color) words[i].style.color = shown[i] = color
      })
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
    return () => {
      unwatch()
      untick()
    }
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
