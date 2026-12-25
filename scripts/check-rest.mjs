/**
 * A visitor who stops to read should not keep the computer busy. This stops at many places of the story
 * and counts the frames in which the site still draws or writes something.
 *
 *   node scripts/check-rest.mjs [--url http://localhost:3000] [--step 0.5] [--mobile]
 *
 * Two things are allowed: twice a second the site looks after itself, and in the evening over Tbilisi the town
 * goes on living, about thirty times a second.
 */
import { openBrowser } from './browser.mjs'

const args = process.argv.slice(2)
const value = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback)
const url = value('url', 'http://localhost:3000')
const step = Number(value('step', 0.5))
const mobile = args.includes('--mobile')

const browser = await openBrowser()
const page = await browser.newPage(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
await page.addInitScript(() => {
  window.__work = 0
  const count = (prototype, names) => {
    for (const name of names) {
      const original = prototype[name]
      prototype[name] = function (...rest) {
        window.__work++
        return original.apply(this, rest)
      }
    }
  }
  count(WebGL2RenderingContext.prototype, ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements'])
  count(CanvasRenderingContext2D.prototype, ['clearRect', 'fillRect', 'fill', 'stroke', 'drawImage'])
})
await page.goto(`${url}/?debug`)
await page.waitForFunction(() => window.__stage?.loading.done, null, { timeout: 40000 })
await page.waitForTimeout(6000)
await page.evaluate(() => new MutationObserver((list) => (window.__work += list.length)).observe(document.documentElement, { subtree: true, attributes: true, childList: true }))

const [limit, screen] = await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, innerHeight])
let places = 0
let restless = 0
for (let y = 0; y < limit; y += screen * step) {
  await page.evaluate((to) => window.scrollTo(0, to), y)
  await page.waitForTimeout(1400)
  const { scene, time, busy, town } = await page.evaluate(async () => {
    const start = performance.now()
    let busy = 0
    let seen = window.__work
    await new Promise((done) => {
      const look = () => {
        if (window.__work !== seen) busy++
        seen = window.__work
        if (performance.now() - start < 1000) requestAnimationFrame(look)
        else done()
      }
      requestAnimationFrame(look)
    })
    const { director } = window.__stage
    const scene = director.current()?.id ?? ''
    const about = director.time('about')
    return { scene, time: director.time(scene), busy, town: about > 0 && about < 3.4 }
  })
  places++
  if (busy <= (town ? 36 : 3)) continue
  restless++
  console.log(`  ${scene} ${time.toFixed(2)}: ${busy} busy frames in a second`)
}
await browser.close()
console.log(`[${mobile ? 'mobile' : 'desktop'}] at rest in ${places - restless} of ${places} places`)
process.exit(restless ? 1 : 0)
