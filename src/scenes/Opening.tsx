'use client'

import { useLayoutEffect } from 'react'
import { director } from '@/engine/director'
import { dot } from '@/engine/dot'
import stills from '@/content/stills.json'
import { anchorHead, headRest, headTrack } from '@/engine/head'
import { intro } from '@/engine/intro'
import { onTick } from '@/engine/loop'
import { ease } from '@/engine/math'
import { goTo } from '@/engine/navigate'
import { disc } from '@/engine/roles'
import { useScene } from '@/engine/useScene'
import { viewport } from '@/engine/viewport'
import { weave, type WovenLetter } from '@/engine/weave'
import css from './Opening.module.css'

/** Kerning that splitting into letters would lose, measured from Boska Medium, in em. */
const KERN: Record<string, number[]> = {
  Digital: [0, 0, 0, 0, 0, -0.01, 0],
  'craft.': [0, 0, -0.02, 0, -0.01, -0.015],
  Built: [0, 0, 0, 0, -0.005],
  with: [0, 0, 0, 0],
  intent: [0, 0, -0.005, -0.02, 0, -0.005],
}

/** Letters that live among his curls, and how deep each one stands. The rest is behind him. */
const WOVEN: Record<'wide' | 'narrow', Record<string, number[]>> = {
  wide: { 'craft.': [NaN, 0.47, 0.53, 0.57, 0.59, 0.61] },
  narrow: { intent: [0.46, 0.49, 0.52, 0.55, 0.57, 0.6] },
}

const LINES = [['Digital', 'craft.'], ['Built', 'with'], ['intent']]

function Letters() {
  return LINES.map((words, l) => (
    <span className={css.line} key={l} data-line={l}>
      {words.map((word) => (
        <span className={css.word} key={word} data-word={word}>
          <span className={css.base} data-base />
          {[...word].map((char, i) => (
            <span
              key={i}
              className={css.char}
              data-char
              style={KERN[word][i] ? { marginLeft: `${KERN[word][i]}em` } : undefined}
            >
              {char}
            </span>
          ))}
          {word === 'intent' && <span className={css.period} data-period />}
        </span>
      ))}
    </span>
  ))
}

/** Tells WebGL where the page has set the letters it takes over. */
function measureLetters(stage: HTMLElement) {
  const origin = stage.getBoundingClientRect()
  const chosen = WOVEN[viewport.mobile ? 'narrow' : 'wide']
  const letters: WovenLetter[] = []
  const at = { left: 0, right: 0, baseline: 0, floor: stage.parentElement!.querySelector<HTMLElement>('[data-foot]')!.offsetTop }
  for (const line of stage.querySelectorAll<HTMLElement>('[data-line]')) {
    const keep = line.style.transform
    line.style.transform = 'none'
    const size = parseFloat(getComputedStyle(line).fontSize)
    for (const word of line.querySelectorAll<HTMLElement>('[data-word]')) {
      const baseline = word.querySelector('[data-base]')!.getBoundingClientRect().bottom - origin.top
      const depth = chosen[word.dataset.word!] ?? []
      if (depth.length) {
        const box = word.getBoundingClientRect()
        Object.assign(at, { left: box.left - origin.left, right: box.right - origin.left, baseline })
      }
      word.querySelectorAll<HTMLElement>('[data-char]').forEach((el, i) => {
        const z = depth[i]
        el.toggleAttribute('data-woven', z > 0)
        if (z > 0) letters.push({ char: el.textContent!, x: el.getBoundingClientRect().left - origin.left, y: baseline, size, z })
      })
    }
    line.style.transform = keep
  }
  weave.set(letters, anchorHead(at))
  headTrack.setInitial(headRest(viewport.mobile))
}

/** Where the photographs of him belong, in letters of the headline: see scripts/stills.mjs. */
const place = (side: 'wide' | 'narrow') =>
  Object.fromEntries(Object.entries(stills.opening[side]).map(([key, value]) => [`--${side}-${key}`, `${value}em`]))

export function Opening() {
  const ref = useScene({
    id: 'opening',
    len: 1.6,
    rest: 0,
    build({ tl, q, all, mobile }) {
      const lines = all('[data-line]')
      // The camera moves in. Letters in his hair fly past it, the rest of the sentence slides away behind him.
      tl.to(q('[data-foot]'), { opacity: 0, y: -24, duration: 0.2, ease: 'power1.in' }, 0.04)
      tl.to(all('[data-foot] a'), { pointerEvents: 'none', duration: 0.001 }, 0.16)
      tl.to(
        lines,
        {
          x: (i) => `${-(mobile ? [4, 7, 10] : [8, 13, 18])[i]}vw`,
          y: (i) => `${(mobile ? [-9, -6, -4] : [-7, -1, 5])[i]}vh`,
          scale: 1.12,
          transformOrigin: '0% 50%',
          duration: 0.95,
          ease: 'power1.in',
        },
        0.05,
      )
      tl.to(lines, { autoAlpha: 0, duration: 0.36, ease: 'power1.in', stagger: 0.05 }, 0.36)
    },
    moves: ({ mobile }) =>
      mobile
        ? [
            // On a phone the period sits in front of his hair, so it climbs over the crown before it goes behind.
            { scene: 'opening', from: 0.12, to: 0.52, pose: () => ({ x: viewport.w * 0.86, y: viewport.h * 0.2, r: 13 }), ease: ease.inOutSine, arc: 0.22 },
            { scene: 'opening', from: 0.52, to: 1.25, pose: disc, ease: ease.inQuad, easeR: ease.outCubic, swap: 0.02, arc: -0.1 },
          ]
        : [{ scene: 'opening', from: 0.12, to: 1.2, pose: disc, ease: ease.inOutSine, swap: 0.02, arc: 0.14 }],
    head: (mobile) => [
      { scene: 'opening', from: 0.06, to: 1.25, set: mobile ? { yaw: -0.06, x: 0.5, y: 0.42, h: 0.8 } : { yaw: -0.05, x: 0.68, y: 0.535, h: 1.2 }, ease: ease.inOutSine },
      { scene: 'opening', from: 0.06, to: 1.25, set: { lx: -1.25, ly: 1.05, lz: 1.75, ax: 0, ay: 0.02, az: 0.4, cone: 17 }, ease: ease.inOutSine },
      { scene: 'opening', from: 0.5, to: 1.25, set: { rim: 0.9 }, ease: ease.inQuad },
    ],
  })

  useLayoutEffect(() => {
    if (viewport.still) return
    const root = ref.current!
    const stage = root.querySelector<HTMLElement>('.stage')!
    const headline = root.querySelector<HTMLElement>('h1')!
    const slot = root.querySelector<HTMLElement>('[data-period]')!
    const measure = () => measureLetters(stage)
    measure()
    const unwatch = director.onMeasure(measure)
    void document.fonts.ready.then(measure)
    const untick = onTick('dom', () => headline.classList.toggle(css.lit, weave.drawn && intro.light === 1))
    const drop = dot.setOrigin(() => {
      const b = slot.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / 2 }
    })
    return () => {
      unwatch()
      untick()
      drop()
    }
  }, [ref])

  return (
    <section
      className="scene"
      id="opening"
      data-scene="opening"
      ref={ref}
      style={{ '--len': 1.6, '--len-m': 1.25 } as React.CSSProperties}
    >
      <div className={`stage ${css.back}`}>
        <h1 className={css.headline}>
          <span className="sr-only">Digital craft. Built with intent.</span>
          <span aria-hidden="true">
            <Letters />
          </span>
        </h1>
        {/* Without motion: David with the letters in his hair, laid exactly over the same letters of the page. */}
        <div className={`${css.headline} ${css.portrait}`} style={{ ...place('wide'), ...place('narrow') } as React.CSSProperties} aria-hidden="true">
          <picture>
            <source media="(max-aspect-ratio: 1/1)" srcSet="/stills/opening-narrow.webp" />
            <img src="/stills/opening-wide.webp" alt="" loading="lazy" decoding="async" />
          </picture>
        </div>
      </div>
      <div className={`stage ${css.front}`}>
        <div className={css.foot} data-foot>
          <p className={css.copy}>
            I’m a web developer, graphic designer and prompt engineer. I bring code, visual identity and practical AI
            workflows together to build fast, thoughtful digital experiences.
          </p>
          <div className={css.actions}>
            <a className="button" href="#work" onClick={(e) => goTo('work', e)}>
              See the work
            </a>
            <a className="link" href="#contact" onClick={(e) => goTo('contact', e)}>
              Get in touch
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
