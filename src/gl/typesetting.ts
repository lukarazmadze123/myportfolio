import { seeded } from '@/engine/math'

const EM = 48
const CELL = 72
const COLUMNS = 16

export interface Glyph {
  /** Atlas rectangle: u, v, width, height. */
  uv: [number, number, number, number]
  /** Quad in em, relative to the pen position on the baseline. */
  box: [number, number, number, number]
}

/** Draws every character the prompt needs into one texture. */
export function buildAtlas(text: string, family: string) {
  const chars = [...new Set(text.replace(/\s/g, ''))]
  const rows = Math.ceil(chars.length / COLUMNS)
  const canvas = document.createElement('canvas')
  canvas.width = COLUMNS * CELL
  canvas.height = rows * CELL
  const ctx = canvas.getContext('2d', { willReadFrequently: false })!
  ctx.font = `500 ${EM}px ${family}`
  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'alphabetic'
  const glyphs = new Map<string, Glyph>()
  chars.forEach((char, i) => {
    const x = (i % COLUMNS) * CELL
    const y = Math.floor(i / COLUMNS) * CELL
    ctx.fillText(char, x + 10, y + 52)
    const width = Math.min(CELL - 2, ctx.measureText(char).width + 16)
    glyphs.set(char, {
      uv: [(x + 2) / canvas.width, 1 - (y + CELL - 2) / canvas.height, width / canvas.width, (CELL - 4) / canvas.height],
      box: [-8 / EM, -(CELL - 2 - 52) / EM, width / EM, (CELL - 4) / EM],
    })
  })
  return { canvas, glyphs }
}

export interface Page {
  size: number
  width: number
  /** x, baseline y in pixels and the row, one entry per printed character. */
  slots: { x: number; y: number; row: number; char: string }[]
}

/**
 * Sets the prompt as a page that fills the screen, using at most `limit` letters.
 * Real advance widths and kerning, so it reads as typesetting and not as a grid.
 */
export function setPage(sentences: readonly string[], family: string, w: number, h: number, limit: number): Page {
  const ctx = document.createElement('canvas').getContext('2d')!
  const width = w * 1.16
  let size = Math.sqrt((w * 1.16 * h) / (limit * 0.72))
  for (let attempt = 0; attempt < 12; attempt++) {
    const slots = typeset(sentences, ctx, family, size, width, h)
    if (slots.length <= limit) return { size, width, slots }
    size *= 1.03
  }
  return { size, width, slots: typeset(sentences, ctx, family, size, width, h).slice(0, limit) }
}

function typeset(sentences: readonly string[], ctx: CanvasRenderingContext2D, family: string, size: number, width: number, h: number) {
  ctx.font = `500 ${size}px ${family}`
  const leading = size * 1.5
  const rows = Math.ceil(h / leading) + 1
  const slots: Page['slots'] = []
  const random = seeded(7)
  for (let row = 0; row < rows; row++) {
    const y = leading * (row + 0.72)
    // Every line starts at a sentence of its own; drifting lines then never look like columns.
    let index = Math.floor(random() * sentences.length)
    let x = 0
    while (x < width) {
      const sentence = sentences[index++ % sentences.length]
      const total = ctx.measureText(`${sentence} `).width
      if (x + total > width * 1.02) {
        // Finish the line with whole words only.
        let part = ''
        for (const word of sentence.split(' ')) {
          if (x + ctx.measureText(`${part}${word}`).width > width - size) break
          part += `${word} `
        }
        place(part, x, y, row)
        break
      }
      place(sentence, x, y, row)
      x += total + size * 0.55
    }
  }
  return slots

  function place(text: string, x0: number, y: number, row: number) {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === ' ') continue
      slots.push({ x: x0 + ctx.measureText(text.slice(0, i)).width, y, row, char: text[i] })
    }
  }
}
