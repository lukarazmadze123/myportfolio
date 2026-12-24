import { site } from '@/config/site'
import { subject, type Letter } from './letter'

/** The same letter for the visitor's own mail app, when the form cannot send it. */
export const mailto = (l: Letter) =>
  `mailto:${site.email}?subject=${encodeURIComponent(subject(l))}&body=${encodeURIComponent(`${l.message}\n\n${l.name}\n${l.email}`)}`

/**
 * Hands the letter to the server, which has the key for sending mail: src/app/api/contact/route.ts.
 * `busy` means too many letters in a short time, `closed` that the server does not know how to send yet.
 */
export async function send(letter: Letter, trap: { botcheck: boolean; seconds: number }): Promise<'sent' | 'busy' | 'closed' | 'failed'> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), 15000)
  try {
    const response = await fetch('/api/contact/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...letter, ...trap }),
      signal: stop.signal,
    })
    if (response.ok) return 'sent'
    const { error } = (await response.json()) as { error?: string }
    return error === 'too_many' ? 'busy' : error === 'not_configured' ? 'closed' : 'failed'
  } catch {
    return 'failed'
  } finally {
    clearTimeout(timer)
  }
}
