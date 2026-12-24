/**
 * The promise of this site is one dot on one path. This scrolls through the whole story,
 * down and back up, and checks that promise on what is really on the screen:
 *
 *   - some of the dot can be seen at every moment
 *   - there is only one: what grows into the next world grows around it
 *   - the dot never jumps between two neighbouring positions
 *   - on the way up it is exactly where it was on the way down
 *   - every word of the header can be read on everything it passes over
 *
 *   node scripts/check-dot.mjs [--url http://localhost:3000] [--step 0.1] [--mobile | --desktop]
 */
import sharp from 'sharp'
import { openBrowser } from './browser.mjs'

const args = process.argv.slice(2)
const value = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback)
const url = value('url', 'http://localhost:3000')
const step = Number(value('step', 0.1))
const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
}
const chosen = Object.keys(DEVICES).filter((name) => !args.includes('--mobile') && !args.includes('--desktop') ? true : args.includes(`--${name}`))

const linear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
/** Brick, and what the evening sun over Tbilisi makes of it from top to bottom. The same colours as `.dot` in globals.css. */
const BRICK = rgb('#b8412a')
const SUN = ['#ffdc9c', '#fc9f4c', '#e0572f'].map(rgb)
const dotColor = (down, hot) => mix(BRICK, down < 0.46 ? mix(SUN[0], SUN[1], down / 0.46) : mix(SUN[1], SUN[2], (down - 0.46) / 0.54), hot)
/** The disc behind him lies in the shadow of the window frame, but it is still red. */
const shaded = (r, g, b) => r > 60 && r > g * 1.75 && r > b * 2
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (hi + 0.05) / (lo + 0.05)
}

async function walk(name) {
  const lines = []
  const say = (text) => lines.push(`[${name}] ${text}`)
  let bad = 0
  const browser = await openBrowser()
  const page = await browser.newPage(DEVICES[name])
  page.on('pageerror', (e) => {
    bad++
    say(`page error: ${e.message.slice(0, 300)}`)
  })
  await page.goto(`${url}/?debug`)
  await page.waitForFunction(() => window.__stage?.loading.done, null, { timeout: 40000 })
  await page.waitForTimeout(2600)
  const { width: w, height: h } = DEVICES[name].viewport
  const limit = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
  const count = Math.ceil(limit / (h * step))

  const late = await page.evaluate(() => {
    const { director, dot } = window.__stage
    const scenes = [...director.scenes.values()].sort((a, b) => a.start - b.start)
    return scenes.slice(0, -1).flatMap(({ id }, i) => {
      const over = Math.max(...dot.moves.filter((m) => m.scene === id).map((m) => m.b)) - scenes[i + 1].start
      return over > 2 ? [`${id} still moves the dot ${over.toFixed()} px after ${scenes[i + 1].id} has begun`] : []
    })
  })
  late.forEach(say)
  const at = (i) => Math.min(limit, i * h * step)
  const go = (y) =>
    page.evaluate((to) => {
      const { jump, director, dot, ink } = window.__stage
      jump(to)
      const { x, y, r, hot = 0 } = dot.pose
      const scene = director.current()?.id
      // What the header is changing to, not where its short fade is right now.
      const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
      // The circle the next world comes in has to keep the dot inside.
      const twins = [...document.querySelectorAll('[data-flood]')].filter((el) => {
        const [out, cx, cy] = (el.style.visibility !== 'hidden' && el.style.clipPath.match(/[\d.-]+/g)?.map(Number)) || []
        return out > 0 && Math.hypot(cx - x, cy - y) + r > out + 2
      })
      return { x, y, r, hot, twins: twins.length, ink: ink.colors.map(rgb), where: `${scene} ${director.time(scene).toFixed(2)}` }
    }, y)

  const words = await page.evaluate(() =>
    [...document.querySelectorAll('[data-header] a')].map((word) => {
      const { left, right, top, bottom } = word.getBoundingClientRect()
      const middle = (top + bottom) / 2
      return { text: word.innerText.trim(), x0: Math.round(left), x1: Math.round(right), y0: Math.round(middle - 11), y1: Math.round(middle + 11) }
    }),
  )

  const down = []
  for (let i = 0; i <= count; i++) {
    const pose = await go(at(i))
    const { data, info } = await sharp(await page.screenshot({ type: 'png' })).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    // Brick pixels inside the circle where the dot says it is. Other brick, such as its light on his hair, does not count.
    let brick = 0
    for (let y = Math.max(0, Math.floor(pose.y - pose.r)); y < Math.min(info.height, pose.y + pose.r); y++) {
      const color = dotColor((y - pose.y + pose.r) / (2 * pose.r), pose.hot)
      for (let x = Math.max(0, Math.floor(pose.x - pose.r)); x < Math.min(info.width, pose.x + pose.r); x++) {
        const p = (y * info.width + x) * 3
        if (Math.hypot(x - pose.x, y - pose.y) >= pose.r) continue
        if (color.every((v, i) => Math.abs(data[p + i] - v) < 22) || (pose.r > 30 && shaded(data[p], data[p + 1], data[p + 2]))) brick++
      }
    }
    // The ground behind each word of the header: the middle one of the colours that are not the type itself.
    const contrasts = words.map(({ x0, x1, y0, y1 }, i) => {
      const color = pose.ink[i]
      const behind = []
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 3) behind.push([...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)])
      behind.sort((a, b) => luminance(a) - luminance(b))
      return contrast(color, behind[Math.floor(behind.length * (luminance(color) > 0.3 ? 0.35 : 0.65))])
    })
    const faintest = contrasts.indexOf(Math.min(...contrasts))
    down.push({ ...pose, brick, contrast: contrasts[faintest], word: words[faintest].text })
  }

  const hidden = down.filter((p) => p.brick < Math.min(12, Math.PI * p.r * p.r * 0.3))
  for (const p of hidden.slice(0, 12)) say(`no dot at ${p.where} (x ${p.x.toFixed()}, y ${p.y.toFixed()}, r ${p.r.toFixed(1)}, ${p.brick} px)`)

  const double = down.filter((p) => p.twins)
  for (const p of double.slice(0, 8)) say(`two dots at ${p.where}`)

  // A step may be long when the dot is thrown, but it cannot cross half the screen.
  const steps = down.slice(1).map((p, i) => ({ where: `${down[i].where} to ${p.where}`, far: Math.max(0, Math.hypot(p.x - down[i].x, p.y - down[i].y) - Math.max(p.r, down[i].r)) / Math.hypot(w, h) }))
  steps.sort((a, b) => b.far - a.far)
  const jumps = steps.filter((s) => s.far > 0.42)
  for (const s of jumps.slice(0, 8)) say(`jump of ${(s.far * 100).toFixed()}% of the screen, ${s.where}`)

  let off = 0
  let worst = ''
  for (let i = count; i >= 0; i--) {
    const pose = await go(at(i))
    const d = Math.hypot(pose.x - down[i].x, pose.y - down[i].y) + Math.abs(pose.r - down[i].r)
    if (d > off) [off, worst] = [d, pose.where]
  }

  const faint = down.filter((p) => p.contrast < 4.5)
  const long = faint.filter((p) => down[down.indexOf(p) + 1]?.contrast < 4.5)
  for (const p of long.slice(0, 10)) say(`"${p.word}" hard to read at ${p.where}: ${p.contrast.toFixed(1)} to 1`)

  bad += late.length + hidden.length + double.length + jumps.length + (off > 1 ? 1 : 0) + long.length
  say(`${count + 1} positions over ${(limit / h).toFixed(1)} screens`)
  say(`dot in sight: ${down.length - hidden.length} of ${down.length}, only one: ${down.length - double.length} of ${down.length}. Longest step: ${(steps[0].far * 100).toFixed()}% of the screen (${steps[0].where})`)
  say(`way back differs by at most ${off.toFixed(2)} px${off > 1 ? ` at ${worst}` : ''}. Header readable in ${down.length - faint.length} of ${down.length}`)
  await browser.close()
  return { lines, bad }
}

const results = await Promise.all(chosen.map(walk))
for (const { lines } of results) console.log(lines.join('\n'))
process.exit(results.some((r) => r.bad) ? 1 : 0)
