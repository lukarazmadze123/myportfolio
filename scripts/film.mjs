/**
 * Films the first seconds of a visit: the dot filling while assets load, its fall, the light coming on.
 *
 *   node scripts/film.mjs [--mobile] [--frames 12] [--slow 900] [--url http://localhost:3100]
 *
 * `--slow` holds back the 3D model by that many milliseconds, like a slow connection would.
 */
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const value = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback)
const mobile = args.includes('--mobile')
const url = value('url', 'http://localhost:3100')
const out = path.resolve('test-shots')
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars'] })
const context = await browser.newContext(
  mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } },
)
const page = await context.newPage()
await page.route('**/*.glb', async (route) => {
  await new Promise((r) => setTimeout(r, Number(value('slow', 900))))
  await route.continue()
})
page.on('pageerror', (e) => console.log('page error:', e.message))
const start = Date.now()
await page.goto(url + '?debug', { waitUntil: 'domcontentloaded' })
const total = Number(value('frames', 12))
for (let i = 0; i < total; i++) {
  await page.screenshot({ path: path.join(out, `film-${String(i).padStart(2, '0')}.png`) })
  console.log(i, `${Date.now() - start} ms`, await page.evaluate(() => (window.__stage ? window.__stage.loading.progress.toFixed(2) : '-')))
  await page.waitForTimeout(60)
}
await browser.close()
