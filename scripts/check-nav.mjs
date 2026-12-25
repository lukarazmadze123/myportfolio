/**
 * Moves around the site the way people do: links, header, back button, shared links, reload, keyboard.
 *
 *   node scripts/check-nav.mjs [--url http://localhost:3000] [--mobile]
 */
import { openBrowser } from './browser.mjs'

const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:3000'
const mobile = args.includes('--mobile')
const device = mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }

const browser = await openBrowser()
const page = await browser.newPage(device)
page.setDefaultTimeout(8000)
let failed = 0
const expect = (what, ok, detail = '') => {
  console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : detail)
  if (!ok) failed++
}
page.on('pageerror', (e) => expect('no page error', false, e.message.slice(0, 300)))
page.on('console', (m) => m.type() === 'error' && expect('no console error', false, m.text().slice(0, 300)))

const state = () =>
  page.evaluate(() => {
    const s = window.__stage
    const { x, y, r } = s.dot.pose
    const stop = document.querySelector('main h1 [data-stop]')?.getBoundingClientRect()
    return {
      path: location.pathname + location.hash,
      scene: s.director.current()?.id,
      time: s.director.current() ? s.director.time(s.director.current().id) : 0,
      y: scrollY,
      dot: { x, y, r },
      flying: !!s.dot.override,
      onTitle: stop ? Math.hypot(stop.left + stop.width / 2 - x, stop.top + stop.height / 2 - y) < 2 : null,
      ring: getComputedStyle(document.querySelector('[data-ring]')).visibility,
    }
  })
const open = async (path) => {
  await page.goto(`${url}${path.includes('#') ? path.replace('#', '?debug#') : `${path}?debug`}`)
  await page.waitForFunction(() => window.__stage?.loading.done || !document.querySelector('[data-scene=opening]'), null, { timeout: 40000 })
}
/** A dev server compiles a page when it is opened for the first time, so wait for the page and not for the clock. */
const settle = async (path) => {
  if (path) await page.waitForURL((u) => u.pathname.startsWith(path), { timeout: 30000 }).catch(() => undefined)
  // The address changes before the dot takes off, so one look at a resting dot is not enough.
  await page.evaluate(() => (window.__calm = 0))
  await page
    .waitForFunction(() => {
      const now = performance.now()
      window.__calm = window.__stage.dot.override ? 0 : window.__calm || now
      return window.__calm && now - window.__calm > 400
    })
    .catch(() => undefined)
}
const go = (scene, time) => page.evaluate(([s, t]) => window.__stage.jump(window.__stage.director.at(s, t)), [scene, time])

/** The dot on every frame while something happens. */
const film = async (action, path) => {
  await page.evaluate(() => {
    window.__film = []
    const roll = () => {
      const { x, y, r } = window.__stage.dot.pose
      window.__film.push([x, y, r])
      if (window.__film.length < 2000) requestAnimationFrame(roll)
    }
    roll()
  })
  await action()
  await settle(path)
  const frames = await page.evaluate(() => window.__film)
  let longest = 0
  for (let i = 1; i < frames.length; i++) longest = Math.max(longest, Math.hypot(frames[i][0] - frames[i - 1][0], frames[i][1] - frames[i - 1][1]))
  return longest / Math.hypot(device.viewport.width, device.viewport.height)
}

// The last scene has a list of links as well.
const menu = page.locator('header').getByRole('navigation')

await open('/')
await page.waitForTimeout(2600)
await go('work-tortini', 2.6)
await page.waitForTimeout(300)
const left = await state()
let far = await film(() => page.getByRole('link', { name: 'Read the Tortini case study' }).click(), '/work/tortini')
let s = await state()
expect('a project opens its case study', s.path.startsWith('/work/tortini'), s.path)
expect('at the top of the page', s.y === 0, s.y)
expect('the dot lands as the full stop of the name', s.onTitle && !s.flying, JSON.stringify(s))
expect('and flew there without a jump', far < 0.2, `${(far * 100).toFixed()}% of the screen in one frame`)

await page.evaluate(() => window.__stage.jump(document.documentElement.scrollHeight))
await page.waitForTimeout(400)
far = await film(() => page.getByRole('link', { name: /Next project/ }).click(), '/work/geoway-travel')
s = await state()
expect('the next project opens from the end of the page', s.path.startsWith('/work/geoway-travel') && s.y === 0, JSON.stringify(s))
expect('the dot is its full stop too', s.onTitle && far < 0.2, `${s.onTitle} ${far}`)

await page.goBack()
await settle('/work/tortini')
s = await state()
expect('back leads to the first case study', s.path.startsWith('/work/tortini'), s.path)
await page.goBack()
await page.waitForSelector('[data-scene=opening]')
await settle()
s = await state()
expect('and back again to the same moment of the story', s.path.startsWith('/') && Math.abs(s.y - left.y) < 4, `${s.y} instead of ${left.y}`)
expect('where the dot is where it was', Math.hypot(s.dot.x - left.dot.x, s.dot.y - left.dot.y) < 3 && !s.flying, JSON.stringify([s.dot, left.dot]))
expect('without the loader', s.ring === 'hidden', s.ring)

await open('/work/geoway-travel/')
await page.waitForTimeout(1700)
s = await state()
expect('a case study can be opened directly', s.onTitle === true, JSON.stringify(s))
await menu.getByRole('link', { name: 'Contact' }).click()
await page.waitForSelector('[data-scene=opening]')
await settle()
s = await state()
expect('the header leads from there to a scene', s.scene === 'contact' && Math.abs(s.time) < 0.05, JSON.stringify(s))

// From a light page to a black one: the header has to change its colour with it.
await open('/work/tortini/')
await page.waitForTimeout(1700)
await menu.getByRole('link', { name: 'Skills' }).click()
await page.waitForSelector('[data-scene=opening]')
await settle()
const light = await page.evaluate(() =>
  ['[data-name]', 'header nav'].map((s) => getComputedStyle(document.querySelector(s)).color.match(/\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0) / 3),
)
expect('and is readable there', light.every((l) => l > 180), light.map(Math.round).join(' and '))

// The address says #work, but by now the visitor is two projects further.
await menu.getByRole('link', { name: 'Work' }).click()
await page.waitForTimeout(1100)
await go('work-geoway-travel', 2.3)
await page.waitForTimeout(300)
const there = await state()
await page.getByRole('link', { name: 'Read the GeoWay Travel case study' }).click()
await settle('/work/geoway-travel')
await page.goBack()
await page.waitForSelector('[data-scene=opening]')
await settle()
s = await state()
expect('back ignores an old #hash in the address', s.path === '/#work' && Math.abs(s.y - there.y) < 4, `${s.path} ${s.y} instead of ${there.y}`)

await open('/#about')
await page.waitForTimeout(1500)
s = await state()
expect('a shared link opens its scene', s.scene === 'about' && Math.abs(s.time - 1.4) < 0.05, `${s.scene} ${s.time}`)
expect('without the curtain', s.ring === 'hidden' && !s.flying, JSON.stringify(s))
await page.evaluate(() => history.replaceState(null, '', location.pathname + '?debug'))
await go('work-geoway-travel', 1.7)
await page.waitForTimeout(300)
await page.reload()
await page.waitForTimeout(3500)
s = await state()
expect('a reload stays where it was', s.scene === 'work-geoway-travel' && !s.flying && s.ring === 'hidden', JSON.stringify(s))

if (!mobile) {
  await open('/')
  await page.waitForTimeout(2600)
  const met = []
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press('Tab')
    await page.waitForTimeout(120)
    const now = await page.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body) return null
      const b = el.getBoundingClientRect()
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
      return { name: (el.getAttribute('aria-label') || el.textContent || el.name || el.id).trim().slice(0, 40), ok: !!hit && (el.contains(hit) || hit.contains(el)) }
    })
    if (!now) break
    met.push(now)
  }
  const names = met.map((m) => m.name)
  expect('the keyboard reaches every case study', ['Tortini', 'GeoWay', 'Prompt'].every((n) => names.some((m) => m.includes(n))), names.join(' | '))
  expect('and the form', names.some((n) => n.startsWith('Send')), names.join(' | '))
  expect('everything in focus can be seen', met.every((m) => m.ok), met.filter((m) => !m.ok).map((m) => m.name).join(' | '))
}
await browser.close()
process.exit(failed ? 1 : 0)
