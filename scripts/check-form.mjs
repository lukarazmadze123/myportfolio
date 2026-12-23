/**
 * Walks through every state of the contact form with a fake Web3Forms.
 * Needs a server that knows a key (any text will do): NEXT_PUBLIC_WEB3FORMS_KEY in .env.local.
 *
 *   node scripts/check-form.mjs [--url http://localhost:3100] [--mobile]
 */
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:3100'
const mobile = args.includes('--mobile')
const name = mobile ? 'mobile' : 'desktop'
await mkdir('test-shots', { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars'] })
const page = await browser.newPage(
  mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } },
)
const problems = []
const expect = (what, ok) => {
  console.log(ok ? 'ok  ' : 'FAIL', what)
  if (!ok) problems.push(what)
}
page.on('pageerror', (e) => expect(`no page error: ${e.message}`, false))

let answer = 'fail'
let received = null
await page.route('https://api.web3forms.com/**', async (route) => {
  received = route.request().postDataJSON()
  await new Promise((r) => setTimeout(r, 500))
  if (answer === 'fail') return route.fulfill({ status: 500, json: { success: false } })
  return route.fulfill({ status: 200, json: { success: true } })
})
const shot = (step) => page.screenshot({ path: `test-shots/form-${name}-${step}.png` })

await page.goto(`${url}/?debug`)
await page.waitForFunction(() => window.__stage?.loading.done, null, { timeout: 30000 })
await page.waitForTimeout(2500)
await page.evaluate(() => window.__stage.jump(document.documentElement.scrollHeight))

await page.getByRole('button', { name: 'Send message' }).click()
expect('empty form is not sent', received === null)
expect('three fields explain what is missing', (await page.locator('[aria-invalid=true]').count()) === 3)
expect('focus moves to the first of them', await page.evaluate(() => document.activeElement.id === 'contact-name'))
await page.waitForTimeout(400)
await shot('1-missing')

await page.getByLabel('Name').fill('Nino')
await page.getByLabel('Email').fill('nino@example')
await page.getByLabel('Message').fill('Hello!\nI would like to talk about a website.')
await page.getByText('Visual identity', { exact: true }).click()
await page.getByRole('button', { name: 'Send message' }).click()
expect('half an address is not accepted', (await page.locator('[aria-invalid=true]').count()) === 1 && received === null)
await page.getByLabel('Email').fill('nino@example.com')

await page.getByRole('button', { name: 'Send message' }).click()
await page.getByRole('button', { name: 'Sending…' }).waitFor()
expect('says that it is sending', true)
await page.getByText('did not go through').waitFor()
expect('a failure keeps the text', (await page.getByLabel('Message').inputValue()).startsWith('Hello!'))
const link = await page.getByRole('link', { name: 'send it from your mail app' }).getAttribute('href')
expect('and offers the mail app with everything filled in', link.startsWith('mailto:') && link.includes('nino%40example.com') && link.includes('Visual%20identity'))
await page.waitForTimeout(300)
await shot('2-failed')

answer = 'ok'
await page.getByRole('button', { name: 'Send message' }).click()
await page.getByText('on its way').waitFor({ state: 'attached' })
expect('the right letter arrived', received.name === 'Nino' && received.topic === 'Visual identity' && received.botcheck === false && !!received.access_key)
await page.waitForTimeout(700)
await shot('3-collapsing')
await page.waitForTimeout(1300)
await shot('4-sent')
const r = await page.evaluate(() => window.__stage.dot.pose.r)
expect('the orange is a full stop again', r < 40)
await page.getByRole('button', { name: 'Write another one' }).click()
await page.waitForTimeout(1000)
expect('and floods the page for the next letter', await page.evaluate(() => window.__stage.dot.override === null && window.__stage.dot.pose.r > 400))
expect('with an empty form', (await page.getByLabel('Message').inputValue()) === '')
await browser.close()
process.exit(problems.length ? 1 : 0)
