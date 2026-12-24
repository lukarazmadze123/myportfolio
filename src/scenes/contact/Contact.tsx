'use client'

import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { site, topics } from '@/config/site'
import { director } from '@/engine/director'
import { dot } from '@/engine/dot'
import { BRICK, ink, WALL } from '@/engine/ink'
import { onTick, remeasure } from '@/engine/loop'
import { goTo } from '@/engine/navigate'
import { viewport } from '@/engine/viewport'
import css from './Contact.module.css'
import { check, LIMITS, type Letter } from './letter'
import { post } from './post'
import { mailto, send } from './send'

type Status = 'writing' | 'sending' | 'failed' | 'busy' | 'handed'

const BLANK: Letter = { name: '', email: '', topic: topics[0], message: '' }

export function Contact() {
  const ref = useRef<HTMLElement>(null)
  const opened = useRef(0)
  const [letter, setLetter] = useState(BLANK)
  const [wrong, setWrong] = useState<ReturnType<typeof check>>({})
  const [status, setStatus] = useState<Status>('writing')

  useLayoutEffect(() => {
    opened.current = performance.now()
    const el = ref.current!
    const release = director.register('contact', el, 1, 0, viewport.h * 0.5)
    remeasure()
    // The page grows and shrinks with the message box and with error lines.
    const observer = new ResizeObserver(() => remeasure())
    observer.observe(el)
    let shown = ''
    const untick = onTick('dom', () => {
      if (viewport.still || director.y < director.at('contact', 0) - viewport.h * 0.7) return
      // At the end the ground gathers itself, and what is written on it goes with it.
      const whole = director.y < director.at('end', 0) || dot.floods
      if (!whole) ink.cover(WALL)
      ink.cover(BRICK, whole ? undefined : dot.pose)
      const box = whole ? null : el.getBoundingClientRect()
      const { x, y, r } = dot.pose
      const cut = box ? `circle(${r.toFixed(1)}px at ${(x - box.left).toFixed(1)}px ${(y - box.top).toFixed(1)}px)` : ''
      if (cut !== shown) el.style.clipPath = shown = cut
    })
    return () => {
      untick()
      observer.disconnect()
      release()
    }
  }, [])

  const field = (key: 'name' | 'email' | 'message') => ({
    id: `contact-${key}`,
    name: key,
    value: letter[key],
    maxLength: LIMITS[key],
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
    setStatus('sending')
    const outcome = await send(letter, { botcheck: new FormData(form).has('botcheck'), seconds: (performance.now() - opened.current) / 1000 })
    if (outcome === 'closed') {
      window.location.href = mailto(letter)
      setStatus('handed')
      return
    }
    if (outcome !== 'sent') {
      setStatus(outcome)
      return
    }
    // The page ends with a thank you, and there it goes.
    setLetter(BLANK)
    setStatus('writing')
    post.set(true)
    goTo('end')
  }

  return (
    <section className={css.contact} id="contact" data-scene="contact" ref={ref}>
      <div className={css.inner} data-floor>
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
            <button className="button" type="submit" aria-disabled={status === 'sending'}>
              {status === 'sending' ? 'Sending…' : 'Send message'}
            </button>
            <p className={css.status} role="status">
              {(status === 'failed' || status === 'busy') && (
                <>
                  {status === 'busy' ? 'That was a lot of messages in a short time.' : 'The message did not go through.'} Your text is still here: try again
                  later, or <a href={mailto(letter)}>send it from your mail app</a>.
                </>
              )}
              {status === 'handed' && 'Your mail app has the message. Press send there.'}
            </p>
          </div>
        </form>

        <address className={css.direct}>
          Or write to <a href={`mailto:${site.email}`}>{site.email}</a>
        </address>
      </div>
    </section>
  )
}
