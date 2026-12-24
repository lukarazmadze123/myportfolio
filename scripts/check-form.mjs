/**
 * Walks through every state of the contact form with a fake server, so no mail is sent.
 * What the real server does with a letter is tested by check-mail.mjs.
 *
 *   node scripts/check-form.mjs [--url http://localhost:3000] [--mobile]
 */
import { mkdir } from 'node:fs/promises'
import { openBrowser } from './browser.mjs'

const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:3000'
const mobile = args.includes('--mobile')
const name = mobile ? 'mobile' : 'desktop'
await mkdir('test-shots', { recursive: true })

const browser = await openBrowser()
const page = await browser.newPage(
  mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } },
)
const problems = []
const expect = (what, ok, detail = '') => {
  console.log(`[${name}]`, ok ? 'ok  ' : 'FAIL', what, ok ? '' : detail)
  if (!ok) problems.push(what)
}
page.on('pageerror', (e) => expect(`no page error: ${e.message}`, false))

const ANSWERS = {
  fail: [502, { error: 'send_failed' }],
  busy: [429, { error: 'too_many' }],
  ok: [200, { ok: true }],
}
let answer = 'fail'
let received = null
await page.route('**/api/contact/', async (route) => {
  received = route.request().postDataJSON()
  await new Promise((r) => setTimeout(r, 500))
  const [status, json] = ANSWERS[answer]
  return route.fulfill({ status, json })
})
const shot = (step) => page.screenshot({ path: `test-shots/form-${name}-${step}.png` })

await page.goto(`${url}/?debug`)
await page.waitForFunction(() => window.__stage?.loading.done, null, { timeout: 30000 })
await page.waitForTimeout(2500)
await page.evaluate(() => window.__stage.jump(window.__stage.director.at('contact', 0)))

const button = page.getByRole('button', { name: 'Send message' })
await button.click()
expect('an empty form is not sent', received === null)
expect('three fields explain what is missing', (await page.locator('[aria-invalid=true]').count()) === 3)
expect('focus moves to the first of them', await page.evaluate(() => document.activeElement.id === 'contact-name'))
await page.waitForTimeout(400)
await shot('1-missing')

await page.getByLabel('Name').fill('Nino')
await page.getByLabel('Email').first().fill('nino@example')
await page.getByLabel('Message').fill('Hello!\nI would like to talk about a website.')
await page.getByText('Visual identity', { exact: true }).click()
await button.click()
expect('half an address is not accepted', (await page.locator('[aria-invalid=true]').count()) === 1 && received === null)
await page.getByLabel('Email').first().fill('nino@example.com')

await button.click()
await page.getByRole('button', { name: 'Sending…' }).waitFor()
expect('it says that it is sending', true)
await page.getByText('did not go through').waitFor()
expect('a failure keeps the text', (await page.getByLabel('Message').inputValue()).startsWith('Hello!'))
const link = await page.getByRole('link', { name: 'send it from your mail app' }).getAttribute('href')
expect('and offers the mail app with everything filled in', link.startsWith('mailto:') && link.includes('nino%40example.com') && link.includes('Visual%20identity'), link)
await page.waitForTimeout(300)
await shot('2-failed')

answer = 'busy'
await button.click()
await page.getByText('a lot of messages').waitFor()
expect('too many letters are explained', true)

answer = 'ok'
await button.click()
await page.getByText('on its way').waitFor({ state: 'attached' })
expect('the right letter arrives', received.name === 'Nino' && received.topic === 'Visual identity' && received.botcheck === false && received.seconds > 2, JSON.stringify(received))
await page.waitForTimeout(450)
await shot('3-gathering')
await page.waitForTimeout(1500)
await shot('4-sent')
const seen = await page.evaluate(() => {
  const { dot, director } = window.__stage
  const b = document.querySelector('#end [data-period]').getBoundingClientRect()
  return { r: dot.pose.r, off: Math.hypot(b.left + b.width / 2 - dot.pose.x, b.top + b.height / 2 - dot.pose.y), scene: director.current().id, words: document.querySelector('#end .sr-only').textContent }
})
expect('the wall says thank you', seen.words === 'Thank you.' && seen.scene === 'end', JSON.stringify(seen))
expect('and the brick is its full stop', seen.r < 40 && seen.off < 2, JSON.stringify(seen))
await page.getByRole('link', { name: 'Write another one' }).click()
await page.waitForTimeout(1300)
expect('the ground is back for the next letter', await page.evaluate(() => window.__stage.dot.floods && window.__stage.director.current().id === 'contact'))
expect('with an empty form', (await page.getByLabel('Message').inputValue()) === '')
expect('and the wall is as it was', (await page.locator('#end .sr-only').first().textContent()) === 'Made in Tbilisi.')
await browser.close()
process.exit(problems.length ? 1 : 0)
