/**
 * Photographs the site with its own shaders, for places that cannot run it:
 *
 *   opening      David with the letters in his hair, for the page without motion
 *   disciplines  one head in all three states: words, blueprint, marble
 *   drawings     the town, the mountains and the cake, for browsers without JavaScript
 *   first        the finished first screen, which the prompt scene shows as its result
 *   social       pictures for link previews, one for every page
 *
 *   npm run dev                        (in another terminal)
 *   npm run stills -- [names] [--url http://localhost:3000]
 *
 * Without a name it takes all of them. Run it after changing the headline, David or a project.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { projects } from '../src/content/projects.ts'

const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:3000'
const wanted = ['opening', 'disciplines', 'drawings', 'first', 'social'].filter((name) => args.includes(name))
const out = path.resolve('public/stills')
await mkdir(out, { recursive: true })
await mkdir('public/social', { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const size = (info) => `${Math.round(info.size / 1024)} KB`
const quiet = 'nextjs-portal { display: none }'

const WIDE = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }
const NARROW = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }

async function open(device, address = '/') {
  const context = await browser.newContext(device)
  const page = await context.newPage()
  await page.goto(`${url}${address}?debug`)
  if (address === '/') await page.waitForFunction(() => window.__stage?.loading.done && window.__stage.portrait.take, null, { timeout: 40000 })
  // Until the dot has landed and the light has found him.
  await page.waitForTimeout(address === '/' ? 4200 : 2200)
  return page
}

const TAKE = {
  async opening() {
    const places = {}
    // The same letters as in the two reference compositions, 1440 and 390 pixels wide, but in windows
    // that are wide enough to show all of him. The page cuts off what does not fit.
    const devices = {
      wide: { viewport: { width: 2000, height: 900 }, deviceScaleFactor: 2 },
      narrow: { viewport: { width: 640, height: 844 }, deviceScaleFactor: 3 },
    }
    for (const [name, device] of Object.entries(devices)) {
      const page = await open(device)
      if (name === 'narrow') {
        await page.addStyleTag({ content: '#opening h1 { --size: 85.41px !important; left: 17px !important } [data-foot] { left: 20px !important; right: auto !important; width: 350px; font-size: 16px } [data-foot] p { font-size: 16px !important }' })
        await page.evaluate(() => {
          const { frame, headTrack } = window.__stage
          dispatchEvent(new Event('resize'))
          window.__stage.jump(0)
          // Where he stands beside these letters on a phone.
          const word = document.querySelector('[data-word="intent"]').getBoundingClientRect()
          const base = document.querySelector('[data-word="intent"] [data-base]').getBoundingClientRect().bottom
          const unit = 303.84
          headTrack.setInitial({ ...headTrack.state, x: (word.left + unit * 0.714) / innerWidth, y: (base + unit * 0.484) / innerHeight, h: (unit * 2) / innerHeight })
          frame(performance.now() / 1000)
        })
        await page.waitForTimeout(400)
      }
      const line = await page.evaluate(() => {
        const h1 = document.querySelector('#opening h1')
        const box = h1.getBoundingClientRect()
        return { left: box.left, top: box.top, size: parseFloat(getComputedStyle(h1).fontSize) }
      })
      // Only the canvas, on nothing.
      const shot = await page.screenshot({
        omitBackground: true,
        style: `${quiet} html, body { background: none !important } header, main, .dot, .ring { opacity: 0 !important }`,
      })
      const ratio = device.deviceScaleFactor
      const { data, info } = await sharp(shot).trim({ background: '#00000000', threshold: 2 }).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toBuffer({ resolveWithObject: true })
      await writeFile(path.join(out, `opening-${name}.webp`), data)
      const em = (px) => +(px / line.size).toFixed(4)
      places[name] = {
        left: em(-info.trimOffsetLeft / ratio - line.left),
        top: em(-info.trimOffsetTop / ratio - line.top),
        width: em(info.width / ratio),
        height: em(info.height / ratio),
      }
      console.log(`opening-${name}`, size(info), JSON.stringify(places[name]))
    }
    await writeFile('src/content/stills.json', `${JSON.stringify({ opening: places }, null, 2)}\n`)
  },

  async disciplines() {
    const page = await open({ viewport: { width: 1500, height: 1500 } })
    // Past the opening, so no headline letters stand in his hair.
    await page.evaluate(() => window.__stage.jump(window.__stage.director.at('disciplines', 0.3)))
    await page.waitForTimeout(300)
    const plain = { breakup: 0, fill: 0, glyphs: 0, leave: 0, settle: 0, shrink: 0, cage: 0, cageOut: 0, lamp: 0, rim: 0, roll: 0 }
    const base = { ...plain, x: 0.5, y: 0.5, h: 1.28, yaw: -0.06, pitch: 0.02, key: 1, lx: -1.25, ly: 1.05, lz: 1.75, ax: 0, ay: 0.02, az: 0.4, cone: 17, fillLight: 0.045 }
    const words = { ...base, breakup: 1, glyphs: 1, leave: 1 }
    const states = [
      { pose: words, to: 0.405 },
      { pose: { ...words, settle: 1, shrink: 1, cage: 1 }, to: 0.565 },
      { pose: { ...base, lx: 0.75, ly: 0.85, lz: 1.45, ay: 0.06, az: 0.2, cone: 34, key: 0.6, fillLight: 0.035 }, to: 1 },
    ]
    const S = 1500
    const layers = []
    let from = 0
    for (const { pose, to } of states) {
      const data = await page.evaluate((p) => window.__stage.portrait.take(p), pose)
      const [left, right] = [Math.round(from * S), Math.round(to * S)]
      const band = await sharp(Buffer.from(data.split(',')[1], 'base64')).flatten({ background: '#060505' }).resize(S, S).extract({ left, top: 0, width: right - left, height: S }).toBuffer()
      layers.push({ input: band, left, top: 0 })
      if (to < 1) layers.push({ input: Buffer.from(`<svg width="2" height="${S}"><rect width="2" height="${S}" fill="#efe8dc" opacity=".85"/></svg>`), left: right - 1, top: 0 })
      from = to
    }
    // The cuts go on top of the bands on both sides of them.
    layers.sort((a, b) => (a.input.length < 200) - (b.input.length < 200))
    const image = await sharp({ create: { width: S, height: S, channels: 3, background: '#060505' } }).composite(layers).png().toBuffer()
    console.log('disciplines', size(await sharp(image).resize(1400).webp({ quality: 80, effort: 6 }).toFile(path.join(out, 'disciplines.webp'))))
  },

  async drawings() {
    const slugs = projects.filter(({ scene }) => scene === 'cake' || scene === 'journey').map(({ slug }) => slug)
    for (const [name, device] of Object.entries({ wide: WIDE, narrow: NARROW })) {
      const context = await browser.newContext({ ...device, reducedMotion: 'reduce' })
      const page = await context.newPage()
      await page.goto(url)
      await page.waitForTimeout(2500)
      const style = `${quiet} header, [data-copy], [data-text] { visibility: hidden !important }`
      for (const [picture, spot] of [...slugs.map((slug) => [slug, `#work-${slug} [data-ground]`]), ['about', '#about']]) {
        const shot = await page.locator(spot).screenshot({ style })
        console.log(`${picture}-${name}`, size(await sharp(shot).resize({ width: name === 'wide' ? 1920 : 780 }).webp({ quality: 78, effort: 6 }).toFile(path.join(out, `${picture}-${name}.webp`))))
      }
      await context.close()
    }
  },

  async first() {
    const periods = {}
    for (const [name, device] of Object.entries({ wide: WIDE, narrow: NARROW })) {
      const page = await open(device)
      const { x, y, r } = await page.evaluate(() => {
        document.querySelector('.dot').style.visibility = 'hidden'
        return window.__stage.dot.pose
      })
      const { width: w, height: h } = device.viewport
      periods[name] = { w, h, x: +(x / w).toFixed(5), y: +(y / w).toFixed(5), r: +(r / w).toFixed(5) }
      const shot = await page.screenshot({ style: quiet })
      const image = sharp(shot).resize({ width: name === 'wide' ? 1600 : 780 })
      console.log(`first-${name}`, size(await image.webp({ quality: 80, effort: 6 }).toFile(path.join(out, `first-${name}.webp`))), JSON.stringify(periods[name]))
    }
    await writeFile('src/content/first-screen.json', `${JSON.stringify(periods, null, 2)}\n`)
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
      }),
    )
  },
}
for (const name of wanted.length ? wanted : Object.keys(TAKE)) await TAKE[name]()
await browser.close()
