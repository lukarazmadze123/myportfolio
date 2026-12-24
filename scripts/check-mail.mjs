/**
 * Asks the mail route (src/app/api/contact/route.ts) everything a visitor or a program might, with a fake Resend.
 * Nothing leaves the computer and no server has to run.
 *
 *   node scripts/check-mail.mjs
 */
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// The route is written for Next.js, where "@/" means the src folder.
registerHooks({
  resolve(name, context, next) {
    if (!name.startsWith('@/')) return next(name, context)
    const file = ['.ts', '.tsx'].map((end) => path.resolve('src', name.slice(2) + end)).find((f) => existsSync(f))
    return next(pathToFileURL(file).href, context)
  },
})
Object.assign(process.env, { RESEND_API_KEY: 'test-key', CONTACT_TO_EMAIL: 'owner@example.com', CONTACT_FROM_EMAIL: 'site@example.com' })
const { POST } = await import('../src/app/api/contact/route.ts')

let answer = () => Response.json({ id: '1' })
let sent = []
globalThis.fetch = async (url, init) => {
  sent.push({ url, headers: init.headers, body: JSON.parse(init.body) })
  return answer()
}
const errors = []
console.error = (...parts) => errors.push(parts.join(' '))

let failed = 0
const expect = (what, ok, detail = '') => {
  console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : detail)
  if (!ok) failed++
}
let visitor = 0
const letter = { name: 'Nino', email: 'nino@example.com', topic: 'Visual identity', message: 'Hello!\nI would like to talk.', botcheck: false, seconds: 30 }
/** Every question comes from another address, unless it says which. */
async function ask(change = {}, { raw, type = 'application/json', from = `10.0.0.${++visitor}` } = {}) {
  sent = []
  const response = await POST(new Request('http://localhost/api/contact/', { method: 'POST', headers: { 'content-type': type, 'x-forwarded-for': from }, body: raw ?? JSON.stringify({ ...letter, ...change }) }))
  return { status: response.status, body: await response.json(), mail: sent[0]?.body, call: sent[0] }
}

let r = await ask()
expect('a letter is sent', r.status === 200 && r.body.ok && sent.length === 1, JSON.stringify(r.body))
expect('to the owner, from the site', r.mail.to[0] === 'owner@example.com' && r.mail.from.includes('<site@example.com>'), JSON.stringify(r.mail))
expect('an answer goes to the visitor', r.mail.reply_to === 'nino@example.com')
expect('the subject says who and what', r.mail.subject === 'Visual identity: Nino', r.mail.subject)
expect('the line breaks are kept', r.mail.text.startsWith('Hello!\nI would like'))
expect('the key stays in the header of the call', r.call.headers.Authorization === 'Bearer test-key' && !JSON.stringify(r.body).includes('test-key'))

r = await ask({ name: '<b>Nino</b>', message: '<script>alert(1)</script>' })
expect('markup arrives as text', !r.mail.html.includes('<script>') && r.mail.html.includes('&lt;script&gt;') && !r.mail.html.includes('<b>'))
r = await ask({ name: 'Nino\r\nBcc: other@example.com' })
expect('no second line gets into the subject', !/[\r\n]/.test(r.mail.subject), JSON.stringify(r.mail.subject))
r = await ask({ topic: 'Buy now' })
expect('an unknown topic becomes the first one', r.mail.subject === 'A website: Nino', r.mail.subject)
r = await ask({ message: 'x'.repeat(9000) })
expect('a very long message is cut', r.status === 200 && r.mail.text.length < 4100, r.mail?.text.length)

for (const [what, change, field] of [
  ['no name', { name: ' ' }, 'name'],
  ['half an address', { email: 'nino@example' }, 'email'],
  ['two addresses', { email: 'a@example.com, b@example.com' }, 'email'],
  ['no message', { message: '' }, 'message'],
  ['a number instead of a name', { name: 5 }, 'name'],
]) {
  r = await ask(change)
  expect(`${what} is refused`, r.status === 400 && r.body.fields?.includes(field) && !sent.length, JSON.stringify(r.body))
}
r = await ask({}, { raw: 'not json' })
expect('nonsense is refused', r.status === 400 && !sent.length, r.status)
r = await ask({}, { raw: '[]' })
expect('a list is refused', r.status === 400 && !sent.length, r.status)
r = await ask({}, { type: 'text/plain' })
expect('other formats are refused', r.status === 415 && !sent.length, r.status)
r = await ask({}, { raw: JSON.stringify({ ...letter, message: 'x'.repeat(30000) }) })
expect('a flood of text is refused', r.status === 413 && !sent.length, r.status)

r = await ask({ botcheck: true })
expect('a program that ticks the hidden box is told what it wants to hear', r.status === 200 && !sent.length)
r = await ask({ seconds: 0.4 })
expect('and so is one that types faster than anybody', r.status === 200 && !sent.length)

const last = []
for (let i = 0; i < 6; i++) last.push((await ask({}, { from: '10.1.1.1' })).status)
expect('the sixth letter in ten minutes has to wait', last.join() === '200,200,200,200,200,429', last.join())

answer = () => Response.json({ message: 'You can only send testing emails to your own address' }, { status: 403 })
r = await ask()
expect('a refusal by Resend is told to the visitor in one word', r.status === 502 && r.body.error === 'send_failed' && !JSON.stringify(r.body).includes('testing'), JSON.stringify(r.body))
expect('and to the log in full', errors.some((e) => e.includes('403') && e.includes('testing emails')), errors.join())
answer = () => {
  throw new Error('no network')
}
r = await ask()
expect('no network is no crash', r.status === 502, r.status)
delete process.env.RESEND_API_KEY
r = await ask()
expect('without a key the page can fall back to the mail app', r.status === 500 && r.body.error === 'not_configured' && !sent.length, JSON.stringify(r.body))
process.exit(failed ? 1 : 0)
