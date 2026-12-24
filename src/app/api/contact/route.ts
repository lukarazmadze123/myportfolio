import { site, topics } from '@/config/site'
import { check, LIMITS, subject, type Letter } from '@/scenes/contact/letter'

/**
 * Receives the contact form and sends it on by email through Resend (https://resend.com).
 *
 * Runs on the server only. Its settings come from the environment and never reach the browser:
 *   RESEND_API_KEY       the secret key from resend.com
 *   CONTACT_TO_EMAIL     where the messages arrive
 *   CONTACT_FROM_EMAIL   the sender, an address on a domain that is verified in Resend
 */

/** At most five letters from one address in ten minutes. Counted per server, which is enough to stop a stuck script. */
const WINDOW = 10 * 60 * 1000
const MOST = 5
const recent = new Map<string, number[]>()

function tooMany(address: string) {
  const now = Date.now()
  for (const [key, times] of recent) if (now - times[times.length - 1] > WINDOW) recent.delete(key)
  const times = (recent.get(address) ?? []).filter((time) => now - time < WINDOW)
  if (times.length >= MOST) return true
  recent.set(address, [...times, now])
  return false
}

const answer = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

const SAFE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => SAFE[c])

/** Drops control characters. Only the message keeps its line breaks. */
const clean = (value: string, lines: boolean) =>
  (lines
    ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    : value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
  ).trim()

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.includes('application/json')) return answer(415, { error: 'json_only' })

  let input: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > 20_000) return answer(413, { error: 'too_long' })
    input = JSON.parse(raw)
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('not an object')
  } catch {
    return answer(400, { error: 'invalid' })
  }

  // A hidden box that only programs tick, and a form that is sent faster than anybody can type.
  if (input.botcheck || (typeof input.seconds === 'number' && input.seconds < 2)) return answer(200, { ok: true })

  const letter = {} as Letter
  for (const key of Object.keys(LIMITS) as (keyof Letter)[]) {
    const value = input[key]
    letter[key] = typeof value === 'string' ? clean(value, key === 'message').slice(0, LIMITS[key]) : ''
  }
  if (!(topics as readonly string[]).includes(letter.topic)) letter.topic = topics[0]
  const wrong = Object.keys(check(letter))
  if (wrong.length) return answer(400, { error: 'invalid', fields: wrong })

  const { RESEND_API_KEY: key, CONTACT_TO_EMAIL: to, CONTACT_FROM_EMAIL: from } = process.env
  if (!key || !to || !from) {
    console.error('Contact form: set RESEND_API_KEY, CONTACT_TO_EMAIL and CONTACT_FROM_EMAIL.')
    return answer(500, { error: 'not_configured' })
  }

  const address = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  if (tooMany(address)) return answer(429, { error: 'too_many' })

  const text = `${letter.message}\n\n${letter.name}\n${letter.email}\n`
  const html = `<div style="font:16px/1.6 Arial,sans-serif;color:#13201b;max-width:600px">
<p style="margin:0;white-space:pre-wrap">${escapeHtml(letter.message)}</p>
<p style="margin:20px 0 0;padding-top:20px;border-top:1px solid #d5dad3">${escapeHtml(letter.name)}<br>${escapeHtml(letter.email)}</p>
</div>`

  try {
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: from.includes('<') ? from : `${site.name} website <${from}>`,
        to: [to],
        reply_to: letter.email,
        subject: subject(letter),
        text,
        html,
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!sent.ok) {
      // Resend explains the reason here. It goes to the server log, not to the visitor.
      console.error(`Contact form: Resend answered ${sent.status}`, (await sent.text()).slice(0, 500))
      return answer(502, { error: 'send_failed' })
    }
  } catch (error) {
    console.error('Contact form: could not reach Resend.', error instanceof Error ? error.message : error)
    return answer(502, { error: 'send_failed' })
  }
  return answer(200, { ok: true })
}
