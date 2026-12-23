/**
 * Photographs David with the site's own shaders, for places that cannot run WebGL:
 * reduced motion, a failed canvas, the social image. Also photographs the finished first screen,
 * which the prompt scene shows as its result, and notes where the period belongs in it.
 *
 *   npm run dev            (in another terminal)
 *   node scripts/stills.mjs [--url http://localhost:3000]
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'

const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:3000'
const out = path.resolve('public/stills')
await mkdir(out, { recursive: true })

const studio = { x: 0.5, y: 0.5, h: 1.3, pitch: 0.02, roll: 0, key: 1, lx: -1.05, ly: 1.32, lz: 1.8, ax: -0.24, ay: -0.16, az: 0.3, cone: 13.5, fillLight: 0.045, rim: 0, breakup: 0, fill: 0, glyphs: 0, leave: 0, settle: 0, shrink: 0, cage: 0, cageOut: 0, lamp: 0 }
const words = { ...studio, breakup: 1, glyphs: 1, leave: 1, settle: 1, lx: -1.25, ly: 1.05, lz: 1.75, ax: 0, ay: 0.02, az: 0.4, cone: 17 }
const POSES = {
  turn: { ...studio, yaw: -1.04 },
  letters: { ...words, yaw: -0.2 },
  blueprint: { ...words, yaw: -Math.PI / 2, pitch: 0, shrink: 1, cage: 1 },
  marble: { ...studio, yaw: -0.42, lx: 0.55, ly: 0.75, lz: 1.35, ax: 0, ay: 0.06, az: 0.2, cone: 34, key: 0.55, fillLight: 0.03 },
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1500, height: 1500 } })
await page.goto(`${url}/?debug`)
await page.waitForFunction(() => window.__stage?.loading.done && window.__stage.portrait.take, null, { timeout: 40000 })
// Past the opening, so no headline letters stand in his hair.
await page.evaluate(() => window.__stage.jump(window.__stage.director.at('disciplines', 0.3)))
await page.waitForTimeout(300)
for (const [name, pose] of Object.entries(POSES)) {
  const data = await page.evaluate((p) => window.__stage.portrait.take(p), pose)
  const image = sharp(Buffer.from(data.split(',')[1], 'base64')).flatten({ background: '#060505' }).resize(1200, 1200)
  const info = await image.webp({ quality: 80, effort: 6 }).toFile(path.join(out, `david-${name}.webp`))
  console.log(name, Math.round(info.size / 1024), 'KB')
}
await page.close()

const SCREENS = {
  wide: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  narrow: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
}
const periods = {}
await Promise.all(
  Object.entries(SCREENS).map(async ([name, device]) => {
    const context = await browser.newContext(device)
    const screen = await context.newPage()
    await screen.goto(`${url}/?debug`)
    await screen.waitForFunction(() => window.__stage?.loading.done, null, { timeout: 40000 })
    // Until the dot has landed and the light has found him.
    await screen.waitForTimeout(4200)
    const { x, y, r } = await screen.evaluate(() => {
      document.querySelector('.dot').style.visibility = 'hidden'
      return window.__stage.dot.pose
    })
    const { width: w, height: h } = device.viewport
    periods[name] = { w, h, x: +(x / w).toFixed(5), y: +(y / w).toFixed(5), r: +(r / w).toFixed(5) }
    const shot = await screen.screenshot({ style: 'nextjs-portal { display: none }' })
    const info = await sharp(shot).resize({ width: name === 'wide' ? 2000 : 780 }).webp({ quality: 80, effort: 6 }).toFile(path.join(out, `first-${name}.webp`))
    console.log(`first-${name}`, Math.round(info.size / 1024), 'KB', JSON.stringify(periods[name]))
    await context.close()
  }),
)
await writeFile('src/content/first-screen.json', `${JSON.stringify({ wide: periods.wide, narrow: periods.narrow }, null, 2)}\n`)
await browser.close()
