/**
 * Photographs the site with its own shaders, for places that cannot run it:
 *
 *   david   four poses for reduced motion and browsers without WebGL   public/stills/david-*.webp
 *   first   the finished first screen, which the prompt scene shows as its result, and where
 *           the period belongs in it                                   public/stills/first-*.webp
 *   social  pictures for link previews, one for every page             public/social/*.jpg
 *
 *   npm run dev                        (in another terminal)
 *   npm run stills -- [david] [first] [social] [--url http://localhost:3000]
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
const wanted = ['david', 'first', 'social'].filter((name) => args.includes(name))
const out = path.resolve('public/stills')
await mkdir(out, { recursive: true })
await mkdir('public/social', { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const size = (info) => `${Math.round(info.size / 1024)} KB`
const quiet = 'nextjs-portal { display: none }'

async function open(device, address = '/') {
  const context = await browser.newContext(device)
  const page = await context.newPage()
  await page.goto(`${url}${address}?debug`)
  if (address === '/') await page.waitForFunction(() => window.__stage?.loading.done && window.__stage.portrait.take, null, { timeout: 40000 })
  // Until the dot has landed and the light has found him.
  await page.waitForTimeout(address === '/' ? 4200 : 2200)
  return page
}

const studio = { x: 0.5, y: 0.5, h: 1.3, pitch: 0.02, roll: 0, key: 1, lx: -1.05, ly: 1.32, lz: 1.8, ax: -0.24, ay: -0.16, az: 0.3, cone: 13.5, fillLight: 0.045, rim: 0, breakup: 0, fill: 0, glyphs: 0, leave: 0, settle: 0, shrink: 0, cage: 0, cageOut: 0, lamp: 0 }
const words = { ...studio, breakup: 1, glyphs: 1, leave: 1, settle: 1, lx: -1.25, ly: 1.05, lz: 1.75, ax: 0, ay: 0.02, az: 0.4, cone: 17 }
const POSES = {
  turn: { ...studio, yaw: -1.04 },
  letters: { ...words, yaw: -0.2 },
  blueprint: { ...words, yaw: -Math.PI / 2, pitch: 0, shrink: 1, cage: 1 },
  marble: { ...studio, yaw: -0.42, lx: 0.55, ly: 0.75, lz: 1.35, ax: 0, ay: 0.06, az: 0.2, cone: 34, key: 0.55, fillLight: 0.03 },
}

const TAKE = {
  async david() {
    const page = await open({ viewport: { width: 1500, height: 1500 } })
    // Past the opening, so no headline letters stand in his hair.
    await page.evaluate(() => window.__stage.jump(window.__stage.director.at('disciplines', 0.3)))
    await page.waitForTimeout(300)
    for (const [name, pose] of Object.entries(POSES)) {
      const data = await page.evaluate((p) => window.__stage.portrait.take(p), pose)
      const image = sharp(Buffer.from(data.split(',')[1], 'base64')).flatten({ background: '#060505' }).resize(1200, 1200)
      console.log(`david-${name}`, size(await image.webp({ quality: 80, effort: 6 }).toFile(path.join(out, `david-${name}.webp`))))
    }
  },

  async first() {
    const screens = {
      wide: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
      narrow: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    }
    const periods = {}
    for (const [name, device] of Object.entries(screens)) {
      const page = await open(device)
      const { x, y, r } = await page.evaluate(() => {
        document.querySelector('.dot').style.visibility = 'hidden'
        return window.__stage.dot.pose
      })
      const { width: w, height: h } = device.viewport
      periods[name] = { w, h, x: +(x / w).toFixed(5), y: +(y / w).toFixed(5), r: +(r / w).toFixed(5) }
      const shot = await page.screenshot({ style: quiet })
      const image = sharp(shot).resize({ width: name === 'wide' ? 2000 : 780 })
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
