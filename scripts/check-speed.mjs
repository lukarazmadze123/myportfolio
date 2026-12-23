/**
 * Scrolls the whole story at a steady pace and counts frames, scene by scene.
 * Run it against the production build: `npm run build && npx serve out -l 3200`.
 *
 *   node scripts/check-speed.mjs [--url http://localhost:3200] [--mobile] [--cpu 2] [--pace 1.4]
 *
 * --cpu slows the processor down by that factor, --pace is the speed in screens per second.
 */
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const value = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback)
const url = value('url', 'http://localhost:3200')
const mobile = args.includes('--mobile')
const cpu = Number(value('cpu', 2))
const pace = Number(value('pace', 1.4))

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars'] })
const page = await browser.newPage(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => console.log('page error:', e.message.slice(0, 300)))
await page.goto(`${url}/?debug`)
await page.waitForFunction(() => window.__stage?.loading.done, null, { timeout: 40000 })
await page.waitForTimeout(3000)
const cdp = await page.context().newCDPSession(page)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })

const frames = await page.evaluate(
  (speed) =>
    new Promise((resolve) => {
      const list = []
      const limit = document.documentElement.scrollHeight - innerHeight
      let last = performance.now()
      let y = scrollY
      const step = (now) => {
        const dt = now - last
        last = now
        const { director } = window.__stage
        const scene = director.current()?.id ?? ''
        list.push([scene, dt, director.time(scene)])
        // The page moves on by the clock, like a finger that does not wait for slow frames.
        y += (dt / 1000) * speed * innerHeight
        if (y >= limit) return resolve(list)
        window.scrollTo(0, y)
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    }),
  pace,
)
const scenes = new Map()
for (const [scene, dt, at] of frames.slice(1)) scenes.set(scene, [...(scenes.get(scene) ?? []), { dt, at }])
console.log(`${mobile ? 'mobile' : 'desktop'}, processor slowed ${cpu} times`)
let slow = false
for (const [scene, list] of scenes) {
  const sorted = [...list].sort((a, b) => a.dt - b.dt)
  const fps = (1000 * list.length) / list.reduce((sum, f) => sum + f.dt, 0)
  const p95 = sorted[Math.floor(sorted.length * 0.95)].dt
  const slowest = sorted.slice(-3).reverse().map((f) => `${f.dt.toFixed(0)} ms at ${f.at.toFixed(2)}`)
  if (fps < 55) slow = true
  console.log(`  ${scene.padEnd(30)} ${fps.toFixed(0).padStart(4)} fps   95% of frames under ${p95.toFixed(1).padStart(5)} ms   longest: ${slowest.join(', ')}`)
}
await browser.close()
process.exit(slow ? 1 : 0)
