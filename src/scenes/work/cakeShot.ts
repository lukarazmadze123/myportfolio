import { lerp, unlerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'

/** The cake at one moment: where its middle is, its two radii, and how far it has become a flat page. */
interface Body {
  cx: number
  rx: number
  b: number
  k: number
}

export interface Slice {
  shown: boolean
  top: number
  bottom: number
  /** Which part of the page it shows, as shares of its height. */
  from: number
  share: number
  /** Outline of its front, and how far icing runs down below it. */
  front: string
  drip: number
}

/** The top of the screenshot in the shape of the finished page, and the colour of every layer seen from above. */
interface Sheet {
  key: string
  page: HTMLCanvasElement
  lids: string[]
}
let sheet: Sheet | null = null

/** The colour a row of the picture has most of. Not the average: text would make it muddy. */
function common(row: Uint8ClampedArray) {
  const heap = new Map<number, number[]>()
  for (let i = 0; i < row.length; i += 4) {
    const key = ((row[i] >> 4) << 8) | ((row[i + 1] >> 4) << 4) | (row[i + 2] >> 4)
    heap.set(key, [...(heap.get(key) ?? []), i])
  }
  const most = [...heap.values()].sort((a, b) => b.length - a.length)[0]
  return `rgb(${[0, 1, 2].map((c) => Math.round(most.reduce((sum, i) => sum + row[i + c], 0) / most.length)).join()})`
}

type Page = { width: number; height: number }
const ratio = () => Math.min(window.devicePixelRatio || 1, viewport.mobile ? 2 : 1.5)

/** Everything slow about it, once for every window size. */
export function cut(image: HTMLImageElement, page: Page, slices: Pick<Slice, 'from' | 'share'>[]): Sheet {
  const [width, height] = [Math.round(page.width * ratio()), Math.round(page.height * ratio())]
  const key = `${image.src} ${width} ${height}`
  if (sheet?.key === key) return sheet
  const flat = Object.assign(document.createElement('canvas'), { width, height })
  const ctx = flat.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  const wide = Math.min(image.naturalWidth, (image.naturalHeight * width) / height)
  ctx.drawImage(image, (image.naturalWidth - wide) / 2, 0, wide, (wide * height) / width, 0, 0, width, height)
  const line = Object.assign(document.createElement('canvas'), { width: 64, height: 1 }).getContext('2d', { willReadFrequently: true })!
  const lids = slices.map(({ from, share }) => {
    line.drawImage(flat, 0, (from + share * 0.03) * height, width, 1, 0, 0, 64, 1)
    return common(line.getImageData(0, 0, 64, 1).data)
  })
  return (sheet = { key, page: flat, lids })
}

/**
 * A real screenshot baked into the cake: every layer carries its part of the page around the front,
 * and when the cake flattens the picture unrolls into the page it was taken from.
 */
export function drawShot(canvas: HTMLCanvasElement, image: HTMLImageElement, { cx, rx, b, k }: Body, slices: Slice[], page: Page, ink: string) {
  const [w, h] = [Math.round(viewport.w * ratio()), Math.round(viewport.h * ratio())]
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(ratio(), 0, 0, ratio(), 0, 0)
  ctx.clearRect(0, 0, viewport.w, viewport.h)
  ctx.lineWidth = 1
  ctx.strokeStyle = ink
  const { page: source, lids } = cut(image, page, slices)

  // Strips follow the curve. They are narrower towards the sides, where it turns away.
  const strips = k > 0.999 ? 1 : viewport.mobile ? 110 : 160
  const edge = (i: number) => (strips === 1 ? i * 2 - 1 : Math.sin((i / strips - 0.5) * Math.PI))
  // Half of the way around at first, straight across at the end.
  const across = (i: number) => (strips === 1 ? i : lerp(i / strips, (edge(i) + 1) / 2, k)) * source.width

  const cuts = 1 - unlerp(0.5, 0.9, k)
  slices.forEach(({ shown, top, bottom, from, share, front, drip }, index) => {
    if (!shown) return
    ctx.beginPath()
    ctx.ellipse(cx, top, rx, Math.max(b, 0.01), 0, 0, Math.PI * 2)
    ctx.fillStyle = lids[index]
    ctx.fill()
    // The cuts close as the cake turns into one page.
    ctx.globalAlpha = cuts
    ctx.stroke()
    ctx.globalAlpha = 1
    const outline = new Path2D(front)
    ctx.save()
    ctx.clip(outline)
    const [sy, tall] = [from * source.height, share * source.height]
    for (let i = 0; i < strips; i++) {
      const [left, right] = [edge(i), edge(i + 1)]
      const fall = b * Math.sqrt(Math.max(0, 1 - ((left + right) / 2) ** 2))
      const [x, width] = [cx + left * rx, (right - left) * rx + 0.6]
      const [sx, wide] = [across(i), across(i + 1) - across(i)]
      ctx.drawImage(source, sx, sy, wide, tall, x, top + fall, width, bottom - top + 0.6)
      // Icing: the last row of the picture runs down.
      if (drip > 0.4) ctx.drawImage(source, sx, sy + tall - 2, wide, 1, x, bottom + fall, width, drip * 1.4)
    }
    ctx.restore()
    ctx.globalAlpha = cuts
    ctx.stroke(outline)
    ctx.globalAlpha = 1
  })
  if (cuts >= 1) return
  const top = slices[slices.length - 1].top
  ctx.globalAlpha = unlerp(0.8, 1, k)
  ctx.strokeRect(cx - rx, top, rx * 2, slices[0].bottom - top)
  ctx.globalAlpha = 1
}
