'use client'

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { gsap } from 'gsap'
import { site, topics } from '@/config/site'
import { director } from '@/engine/director'
import { blend, dot } from '@/engine/dot'
import { headTrack } from '@/engine/head'
import { ink, NIGHT, ORANGE } from '@/engine/ink'
import { onTick, remeasure } from '@/engine/loop'
import { ease } from '@/engine/math'
import { stage } from '@/engine/stage'
import { viewport } from '@/engine/viewport'
import css from './Contact.module.css'
import { check, mailto, send, type Letter } from './send'

type Status = 'writing' | 'sending' | 'sent' | 'failed' | 'handed'

/** How David stands behind the last words: in the light of the first screen, a little more turned to the visitor. */
const FINALE = {
  common: { yaw: -0.74, pitch: 0.02, key: 1, lx: -1.05, ly: 1.32, lz: 1.8, ax: -0.2, ay: -0.1, az: 0.3, cone: 15, fillLight: 0.04, lamp: 0 },
  wide: { x: 0.83, y: 0.52, h: 1.3 },
  narrow: { x: 0.56, y: 0.61, h: 0.74 },
}

const BLANK: Letter = { name: '', email: '', topic: topics[0], message: '' }

export function Contact() {
  const ref = useRef<HTMLElement>(null)
  const thanks = useRef<HTMLDivElement>(null)
  const [letter, setLetter] = useState(BLANK)
  const [wrong, setWrong] = useState<ReturnType<typeof check>>({})
  const [status, setStatus] = useState<Status>('writing')
  const live = !!site.web3formsKey

  useLayoutEffect(() => {
    const el = ref.current!
    const release = director.register('contact', el, 1, 0, viewport.h * 0.5)
    // Out of sight at this point, so he can change without anybody noticing.
    const pose = headTrack.contribute('contact', [
      { scene: 'contact', from: -0.2, to: -0.1, set: { ...FINALE.common, ...(viewport.mobile ? FINALE.narrow : FINALE.wide) } },
    ])
    remeasure()
    // The page grows and shrinks with the message box and with error lines.
    const observer = new ResizeObserver(() => remeasure())
    observer.observe(el)
    const untick = onTick('dom', () => {
      if (director.y < director.at('contact', 0) - viewport.h * 0.7) return
      // Black on the orange, ivory on the black that is left when it gathers itself.
      if (stage.finale) ink.cover(NIGHT)
      ink.cover(ORANGE, stage.finale ? dot.pose : undefined)
    })
    return () => {
      untick()
      observer.disconnect()
      pose()
      release()
    }
  }, [])

  // The message is away: the orange gathers itself and becomes a full stop again.
  useEffect(() => {
    if (status !== 'sent') return
    thanks.current!.focus({ preventScroll: true })
    if (viewport.still) return
    stage.finale = true
    const slot = thanks.current!.querySelector<HTMLElement>('[data-stop]')!
    const state = { k: 0 }
    const place = () => {
      const b = slot.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / 2, front: true, sx: 1, sy: 1, rot: 0 }
    }
    dot.override = (track) => blend(track, place(), state.k, { ease: ease.linear })
    const collapse = gsap.to(state, { k: 1, duration: 1.15, delay: 0.25, ease: 'power3.inOut' })
    gsap.fromTo(thanks.current, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.45, delay: 0.95 })
    const untick = onTick('dom', () => {
      // Scrolled back to the town: the sun has to be there.
      if (director.y < director.at('contact', 0) - viewport.h * 0.7) setStatus('writing')
    })
    return () => {
      untick()
      collapse.kill()
      const back = { k: state.k }
      const from = place()
      const spread: typeof dot.override = (track) => blend(track, from, back.k, { ease: ease.linear })
      gsap.to(back, {
        k: 0,
        duration: 0.7,
        ease: 'power3.inOut',
        onComplete: () => {
          if (dot.override === spread) dot.override = null
          stage.finale = false
        },
      })
      dot.override = spread
    }
  }, [status])

  const field = (key: keyof Letter) => ({
    id: `contact-${key}`,
    name: key,
    value: letter[key],
    'aria-invalid': wrong[key] ? true : undefined,
    'aria-describedby': wrong[key] ? `contact-${key}-wrong` : undefined,
    onChange: (e: { target: { value: string } }) => {
      setLetter((l) => ({ ...l, [key]: e.target.value }))
      if (wrong[key]) setWrong((w) => ({ ...w, [key]: undefined }))
    },
  })
  const hint = (key: keyof Letter) =>
    wrong[key] && (
      <p className={css.wrong} id={`contact-${key}-wrong`}>
        {wrong[key]}
      </p>
    )

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (status === 'sending') return
    const form = e.currentTarget
    const problems = check(letter)
    setWrong(problems)
    const first = Object.keys(problems)[0]
    if (first) {
      form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
      return
    }
    if (!live) {
      window.location.href = mailto(letter)
      setStatus('handed')
      return
    }
    setStatus('sending')
    try {
      await send(letter, new FormData(form).has('botcheck'))
      setLetter(BLANK)
      setStatus('sent')
    } catch {
      setStatus('failed')
    }
  }

  return (
    <section className={css.contact} id="contact" data-scene="contact" ref={ref} data-status={status}>
      <div className={css.inner} data-floor inert={status === 'sent'}>
        <h2 className={css.title}>Let’s create something great together.</h2>

        {/* Without JavaScript the browser hands the fields to the mail app. */}
        <form className={css.form} action={`mailto:${site.email}`} method="post" encType="text/plain" onSubmit={submit} noValidate>
          <div className={css.pair}>
            <div className={css.field}>
              <label htmlFor="contact-name">Name</label>
              <input type="text" autoComplete="name" required {...field('name')} />
              {hint('name')}
            </div>
            <div className={css.field}>
              <label htmlFor="contact-email">Email</label>
              <input type="email" autoComplete="email" inputMode="email" required {...field('email')} />
              {hint('email')}
            </div>
          </div>
          <fieldset className={css.topics}>
            <legend>Topic</legend>
            {topics.map((topic) => (
              <label key={topic}>
                <input type="radio" name="topic" value={topic} checked={letter.topic === topic} onChange={() => setLetter((l) => ({ ...l, topic }))} />
                <span>{topic}</span>
              </label>
            ))}
          </fieldset>
          <div className={css.field}>
            <label htmlFor="contact-message">Message</label>
            <textarea rows={3} required data-lenis-prevent {...field('message')} />
            {hint('message')}
          </div>
          {/* People never see this box. Programs that fill in everything do. */}
          <input className={css.trap} type="checkbox" name="botcheck" tabIndex={-1} aria-hidden="true" autoComplete="off" />

          <div className={css.send}>
            <button className={css.button} type="submit" aria-disabled={status === 'sending'}>
              {status === 'sending' ? 'Sending…' : 'Send message'}
            </button>
            <p className={css.status} role="status">
              {status === 'failed' && (
                <>
                  The message did not go through. Your text is still here: try again, or{' '}
                  <a href={mailto(letter)}>send it from your mail app</a>.
                </>
              )}
              {status === 'handed' && 'Your mail app has the message. Press send there.'}
              {status === 'writing' && !live && 'Opens your mail app with the message filled in.'}
            </p>
          </div>
        </form>

        <address className={css.direct}>
          <a href={`mailto:${site.email}`}>{site.email}</a>
          <a href={site.linkedin.href} rel="me noopener" target="_blank">
            {site.linkedin.label}
          </a>
        </address>
      </div>

      <div className={css.thanks} ref={thanks} hidden={status !== 'sent'} tabIndex={-1}>
        <p className={css.big}>
          Thank you
          <span className={css.stop} data-stop aria-hidden="true" />
          <span className="sr-only">.</span>
        </p>
        <p>Your message is on its way to me.</p>
        <button type="button" className="link" onClick={() => setStatus('writing')}>
          Write another one
        </button>
      </div>

      <footer className={css.footer}>
        <p>© {new Date().getFullYear()} {site.name}</p>
        <p>
          David: 3D scan by SMK, Copenhagen. Maps: ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
            OpenStreetMap contributors
          </a>
          . Terrain: SRTM, courtesy of the USGS.
        </p>
      </footer>
    </section>
  )
}
