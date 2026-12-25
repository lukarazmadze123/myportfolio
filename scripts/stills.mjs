/**
 * Photographs the site with its own shaders, for places that cannot run it:
 *
 *   opening      the bust, its shadow and the light on the wall, for the page without motion
 *   disciplines  one head in all three states: things, blueprint, marble
 *   end          the same wall in the evening
 *   map          the map of the road at its last moment, for the page without motion
 *   drawings     the evening, the road and the cake, for browsers without JavaScript
 *   first        the finished first screen, which the prompt scene shows as its result
 *   social       pictures for link previews, one for every page
 *
 *   npm run dev                        (in another terminal)
 *   npm run stills -- [names] [--url http://localhost:3000]
 *
 * Without a name it takes all of them. Run it after changing the headline, the bust or a project.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { projects } from '../src/content/projects.ts'
import { openBrowser } from './browser.mjs'

const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:3000'
const wanted = ['opening', 'disciplines', 'end', 'map', 'drawings', 'first', 'social'].filter((name) => args.includes(name))
const out = path.resolve('public/stills')
await mkdir(out, { recursive: true })
await mkdir('public/social', { recursive: true })

const browser = await openBrowser()
const size = (info) => `${Math.round(info.size / 1024)} KB`
const quiet = 'nextjs-portal { display: none }'
/** Only what the canvas draws, on nothing: in the page the picture lies on the real wall, over the real words. */
const canvasOnly = `${quiet} html, body { background: none !important } header, main, .wall, .shade, .sill, .dot, .ring { opacity: 0 !important }`

const WIDE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }
const NARROW = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
const DEVICES = Object.entries({ wide: WIDE, narrow: NARROW })
/** The bust itself comes in more shapes, see components/Portrait: a phone while its toolbars are there, and a tablet. */
const SHAPES = [
  ...DEVICES,
  ['short', { ...NARROW, viewport: { width: 390, height: 664 } }],
  ['tablet', { ...NARROW, viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2 }],
]

async function open(device, address = '/') {
  const context = await browser.newContext(device)
  const page = await context.newPage()
  await page.goto(`${url}${address}?debug`)
  if (address === '/') await page.waitForFunction(() => window.__stage?.loading.done && window.__stage.portrait.take, null, { timeout: 40000 })
  // Until the dot has landed and the light has found him.
  await page.waitForTimeout(address === '/' ? 4200 : 2200)
  return page
}

/** A picture with holes in it. Fewer steps between clear and solid make it five times lighter, and nobody can see them. */
async function save(image, name, width) {
  const info = await sharp(image).resize({ width }).webp({ quality: 76, alphaQuality: 60, effort: 6 }).toFile(path.join(out, `${name}.webp`))
  console.log(name, size(info))
}
const WIDTHS = { wide: 2400, narrow: 1080, short: 1080, tablet: 1640 }

const TAKE = {
  opening: () =>
    Promise.all(
      SHAPES.map(async ([name, device]) => {
        const page = await open(device)
        await save(await page.screenshot({ omitBackground: true, style: canvasOnly }), `opening-${name}`, WIDTHS[name])
        await page.context().close()
      }),
    ),

  end: () =>
    Promise.all(
      SHAPES.map(async ([name, device]) => {
        const page = await open(device)
        await page.evaluate(() => window.__stage.jump(document.documentElement.scrollHeight))
        await page.waitForTimeout(900)
        await save(await page.screenshot({ omitBackground: true, style: canvasOnly }), `end-${name}`, WIDTHS[name])
        await page.context().close()
      }),
    ),

  disciplines: () =>
    Promise.all(
      Object.entries({
        wide: { viewport: { width: 1440, height: 900 }, at: { x: 0.73, h: 1.06 }, cuts: [0.692, 0.75] },
        narrow: { viewport: { width: 640, height: 690 }, at: { x: 0.5, h: 1.1 }, cuts: [0.415, 0.535] },
      }).map(async ([name, { viewport, at, cuts }]) => {
        const page = await open({ viewport, deviceScaleFactor: 2 })
        await page.evaluate(() => window.__stage.jump(window.__stage.director.at('disciplines', 1.1)))
        await page.waitForTimeout(400)
        // His shoulders end at the lower edge of the picture, as everywhere (`standing` and FOOT in src/engine/head.ts).
        const marble = {
          ...at, y: 1.004 - at.h * 0.55, yaw: -0.2, pitch: 0.02, roll: 0, sun: 0.86, sky: 1, sx: -0.76, sy: 0.37, dusk: 0, rim: 0, lamp: 0,
          breakup: 0, fill: 0, things: 0, leave: 0, settle: 0, shrink: 0, cage: 0, cageOut: 0,
        }
        const things = { ...marble, breakup: 1, things: 1 }
        const blueprint = { ...things, leave: 1, settle: 1, shrink: 1, cage: 1, sun: 0, sky: 0.42 }
        const [width, height] = [viewport.width * 2, viewport.height * 2]
        const layers = []
        let left = 0
        for (const [pose, to] of [[things, cuts[0]], [blueprint, cuts[1]], [marble, 1]]) {
          const data = await page.evaluate((p) => window.__stage.portrait.take(p), pose)
          const right = Math.round(to * width)
          layers.push({ input: await sharp(Buffer.from(data.split(',')[1], 'base64')).resize(width, height).extract({ left, top: 0, width: right - left, height }).png().toBuffer(), left, top: 0 })
          left = right
        }
        const image = await sharp({ create: { width, height, channels: 4, background: '#0000' } }).composite(layers).png().toBuffer()
        await save(image, `disciplines-${name}`, name === 'wide' ? 2400 : 1200)
        await page.context().close()
      }),
    ),

  // Both sizes are those of STILL_SIZE in src/scenes/work/road.ts, which puts the names on these pictures.
  async map() {
    const sizes = { wide: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }, tall: { viewport: { width: 600, height: 733 }, deviceScaleFactor: 1.5 } }
    for (const [name, device] of Object.entries(sizes)) {
      const page = await open(device)
      await page.evaluate(() => window.__stage.jump(window.__stage.director.at('work-geoway-travel', 2.45)))
      // Long enough for the map to arrive on the graphics card.
      await page.waitForTimeout(6000)
      const style = `${quiet} body * { visibility: hidden !important } [data-chart], [data-chart] canvas { visibility: visible !important }`
      const shot = await page.locator('[data-chart]').screenshot({ style })
      console.log(`map/still-${name}`, size(await sharp(shot).resize({ width: name === 'wide' ? 1600 : 900 }).webp({ quality: 82, effort: 6 }).toFile(`public/map/still-${name}.webp`)))
      await page.context().close()
    }
  },

  async drawings() {
    const slugs = projects.filter(({ scene }) => scene === 'cake' || scene === 'journey').map(({ slug }) => slug)
    await Promise.all(
      DEVICES.map(async ([name, device]) => {
        const context = await browser.newContext({ ...device, deviceScaleFactor: 2, reducedMotion: 'reduce' })
        const page = await context.newPage()
        await page.goto(url)
        await page.waitForTimeout(2500)
        const style = `${quiet} header, [data-copy], [data-text] { visibility: hidden !important }`
        for (const [picture, spot] of [...slugs.map((slug) => [slug, `#work-${slug} [data-ground]`]), ['about', '#about']]) {
          // Its photographs are not loaded before it is near.
          await page.locator(spot).scrollIntoViewIfNeeded()
          await page.waitForTimeout(1200)
          const shot = await page.locator(spot).screenshot({ style })
          console.log(`${picture}-${name}`, size(await sharp(shot).resize({ width: name === 'wide' ? 1920 : 780 }).webp({ quality: 78, effort: 6 }).toFile(path.join(out, `${picture}-${name}.webp`))))
        }
        await context.close()
      }),
    )
  },

  async first() {
    const periods = {}
    await Promise.all(
      DEVICES.map(async ([name, device]) => {
        const page = await open({ ...device, deviceScaleFactor: 2 })
        const { x, y, r } = await page.evaluate(() => {
          document.querySelector('.dot').style.visibility = 'hidden'
          return window.__stage.dot.pose
        })
        const { width: w, height: h } = device.viewport
        periods[name] = { w, h, x: +(x / w).toFixed(5), y: +(y / w).toFixed(5), r: +(r / w).toFixed(5) }
        const shot = await page.screenshot({ style: quiet })
        const image = sharp(shot).resize({ width: name === 'wide' ? 1600 : 780 })
        console.log(`first-${name}`, size(await image.webp({ quality: 80, effort: 6 }).toFile(path.join(out, `first-${name}.webp`))), JSON.stringify(periods[name]))
        await page.context().close()
      }),
    )
    await writeFile('src/content/first-screen.json', `${JSON.stringify({ wide: periods.wide, narrow: periods.narrow }, null, 2)}\n`)
  },

  async social() {
    const device = { viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 }
    // Only what can be read in a small preview.
    const style = `${quiet} header nav, [data-foot] { visibility: hidden !important }`
    await Promise.all(
      [['home', '/'], ...projects.map(({ slug }) => [slug, `/work/${slug}/`])].map(async ([name, address]) => {
        const page = await open(device, address)
        const shot = await page.screenshot({ style })
        const image = sharp(shot).resize({ width: 1200 })
        console.log(`social/${name}`, size(await image.jpeg({ quality: 86, mozjpeg: true }).toFile(`public/social/${name}.jpg`)))
        await page.context().close()
      }),
    )
  },
}
for (const name of wanted.length ? wanted : Object.keys(TAKE)) await TAKE[name]()
await browser.close()
