/**
 * Somebody drags a corner of the window or turns the phone in the middle of the story.
 * The reader has to stay at the same moment, and whatever is drawn has to fit the new window.
 *
 *   node scripts/check-size.mjs [--url http://localhost:3000]
 */
import { openBrowser } from './browser.mjs'

const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:3000'

const phone = { deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const changes = [
  { name: 'lower window', from: [1440, 900], to: [1440, 700] },
  { name: 'larger window', from: [1180, 760], to: [1700, 960] },
  { name: 'narrow window', from: [1440, 900], to: [820, 1080] },
  { name: 'dragged corner', from: [1440, 900], to: [1100, 740], steps: 24 },
  { name: 'phone on its side', from: [390, 844], to: [844, 390], context: phone },
  { name: 'phone upright', from: [844, 390], to: [390, 844], context: phone },
]
const moments = [['opening', 0.4], ['disciplines', 0.3], ['disciplines', 1.1], ['disciplines', 2.4], ['disciplines', 3.1], ['tortini', 1.4], ['tortini', 2.6], ['geoway', 0.9], ['geoway', 2.4], ['prompt', 1.6], ['about', 1.2], ['about', 2.6], ['contact', 0.7], ['end', 1.2]]

/** `wanted` is the moment at which the page should be. */
const read = (wanted) => {
  const { director, dot, viewport } = window.__stage
  const box = document.querySelector('.canvas canvas').getBoundingClientRect()
  return {
    y: window.scrollY,
    place: director.place(),
    away: wanted ? Math.abs(window.scrollY - director.at(wanted.id, wanted.time)) : 0,
    dot: [dot.pose.x, dot.pose.y, dot.pose.r],
    off: Math.max(Math.abs(box.width - viewport.w), Math.abs(box.height - viewport.h)),
  }
}
/** Straight to a moment, without the change of the window. */
const go = ([id, time]) => {
  const { director, jump } = window.__stage
  jump(director.at([...director.scenes.keys()].find((key) => key.includes(id)), time))
}

const browser = await openBrowser()
let failures = 0
// Side by side: each of them mostly waits for the page to come to rest.
async function change({ name, from, to, steps = 1, context }) {
  const page = await browser.newPage({ viewport: { width: from[0], height: from[1] }, ...context })
  await page.goto(`${url}/?debug`)
  await page.waitForFunction(() => window.__stage?.loading.done, null, { timeout: 40000 })
  await page.waitForTimeout(4000)
  const resize = (size) => page.setViewportSize({ width: size[0], height: size[1] })
  const wrong = []
  for (const moment of moments) {
    await page.evaluate(go, moment)
    await page.waitForTimeout(500)
    const before = await page.evaluate(read)
    for (let i = 1; i <= steps; i++) await resize(from.map((v, k) => Math.round(v + ((to[k] - v) * i) / steps)))
    // ScrollTrigger measures again 0.2 s after the last change. Then the dot comes to rest.
    await page.waitForTimeout(1400)
    const after = await page.evaluate(read, before.place)
    // The same moment, reached the ordinary way.
    await page.evaluate(go, ['contact', 1])
    await page.evaluate(go, [before.place.id, before.place.time])
    await page.waitForTimeout(1200)
    const plain = await page.evaluate(read)
    await page.evaluate((y) => window.__stage.jump(y), after.y)
    await resize(from)
    await page.waitForTimeout(700)
    const back = await page.evaluate(read)

    const at = `${before.place.id} ${before.place.time.toFixed(2)}`
    if (after.away > 2) wrong.push(`${at} became ${after.place.id} ${after.place.time.toFixed(2)}`)
    if (after.off > 1) wrong.push(`${at}: the canvas is ${after.off.toFixed(0)} px off`)
    const apart = Math.max(...after.dot.map((v, i) => Math.abs(v - plain.dot[i])))
    if (apart > 1.5) wrong.push(`${at}: the dot is ${apart.toFixed(1)} px from its place`)
    if (Math.abs(back.y - before.y) > 2) wrong.push(`${at}: ${Math.abs(back.y - before.y).toFixed(0)} px away after the way back`)
  }
  await page.close()
  failures += wrong.length
  console.log(`${wrong.length ? 'FAIL' : 'ok  '}  ${name}, ${from.join('x')} to ${to.join('x')}, at ${moments.length} moments`)
  for (const line of wrong) console.log(`      ${line}`)
}
await Promise.all(changes.map(change))
await browser.close()
process.exit(failures ? 1 : 0)
