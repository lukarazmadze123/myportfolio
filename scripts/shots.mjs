/**
 * Screenshots of any moment of the story.
 *
 *   node scripts/shots.mjs opening:0,0.8,1.6 disciplines:0.4 [--mobile] [--both] [--reduced]
 *                          [--url http://localhost:3100] [--out test-shots] [--eval "js"]
 *
 * Other pages have no scenes, so there the numbers are screens from the top:
 *   node scripts/shots.mjs --path /work/tortini/ --at 0,1,2.5
 *
 * Every moment is its own file: <out>/<device>-<scene>-<time>.png
 */
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const value = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback)
const url = value('url', 'http://localhost:3100')
const out = path.resolve(value('out', 'test-shots'))
const inject = value('eval', '')
const wait = Number(value('wait', 350))
const cues = args.filter((a) => /^[\w-]+:[\d.,]+$/.test(a)).flatMap((a) => {
  const [scene, times] = a.split(':')
  return times.split(',').map((t) => ({ scene, time: Number(t) }))
})

const route = value('path', '/')
const stops = value('at', '').split(',').filter(Boolean).map(Number)

const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}
const devices = flag('both') ? ['desktop', 'mobile'] : flag('mobile') ? ['mobile'] : ['desktop']

await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars'],
})

await Promise.all(
  devices.map(async (device) => {
    const context = await browser.newContext({ ...DEVICES[device], reducedMotion: flag('reduced') ? 'reduce' : 'no-preference' })
    const page = await context.newPage()
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${device}] ${m.type()}: ${m.text().slice(0, 600)}`))
    page.on('pageerror', (e) => console.log(`[${device}] page error: ${e.message.slice(0, 600)}`))
    await page.goto(`${url}${route}?debug`, { waitUntil: 'load' })
    if (flag('reduced')) {
      await page.waitForTimeout(600)
      await page.screenshot({ path: path.join(out, `${device}-reduced.png`), fullPage: true })
      await context.close()
      return
    }
    if (stops.length) {
      await page.waitForTimeout(1800)
      const name = route.replaceAll('/', ' ').trim().replaceAll(' ', '-') || 'page'
      for (const at of stops) {
        await page.evaluate((t) => window.__stage.jump(t * window.innerHeight), at)
        await page.waitForTimeout(wait)
        await page.screenshot({ path: path.join(out, `${device}-${name}-${at.toFixed(2)}.png`) })
      }
      await context.close()
      return
    }
    await page.waitForFunction(() => window.__stage?.loading.done, null, { timeout: 30000 }).catch(() => console.log(`[${device}] never finished loading`))
    await page.waitForTimeout(Number(value('intro', 2600)))
    if (inject) await page.evaluate(inject)
    for (const { scene, time } of cues) {
      const y = await page.evaluate(([s, t]) => {
        const y = window.__stage.director.at(s, t)
        window.__stage.jump(y)
        return y
      }, [scene, time])
      if (Number.isNaN(y)) {
        console.log(`[${device}] unknown scene ${scene}`)
        continue
      }
      await page.waitForTimeout(wait)
      await page.screenshot({ path: path.join(out, `${device}-${scene}-${time.toFixed(2)}.png`) })
    }
    await context.close()
  }),
)
await browser.close()
