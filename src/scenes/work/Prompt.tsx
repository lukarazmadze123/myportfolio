'use client'

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import first from '@/content/first-screen.json'
import type { Project } from '@/content/projects'
import { director } from '@/engine/director'
import type { DotMove, PoseInput } from '@/engine/dot'
import { clamp, ease, lerp, unlerp } from '@/engine/math'
import { loadPicture } from '@/engine/picture'
import { viewport } from '@/engine/viewport'
import css from './Prompt.module.css'
import { straight, wire, type Piece, type Point, type Wire } from './wire'
import { sceneId, World } from './World'

const LEN = 3.7
const REST = 1.98
const HARD = [0.6, 1.4, 2.3, 2.6, 2.76]

/** The way people really write to a model. It asks for this very website. */
const REQUEST =
  'hey can u make me a site for my work, web developer and designer from tbilisi, dark, david in 3d, one orange dot, fast on phones, no template look pls, just the code'

/** The same request, sorted. Words in [brackets] are the visitor's own and fly here from the line above. */
const PARTS = [
  { label: 'Role', text: 'Senior [web] [developer] [and] [designer].' },
  { label: 'Context', text: 'A [site] [for] [my] [work]. [from|From] [tbilisi|Tbilisi]. [david|David] [in] [3d|3D], [one] [orange] [dot].' },
  { label: 'Constraints', text: '[dark|Dark]. [fast|Fast] [on] [phones]. [no|No] [template] [look].' },
  { label: 'Output format', text: '[the|The] [code], scene by scene.' },
]

const words = REQUEST.split(' ').map((raw) => ({ word: raw.replace(',', ''), tail: raw.endsWith(',') ? ',' : '' }))
const parts = PARTS.map(({ label, text }) => ({
  label,
  pieces: text.split(/(\[[^\]]+\])/).filter(Boolean).map((piece) => {
    const [from, to = from] = piece.replace(/[[\]]/g, '').split('|')
    return piece.startsWith('[') ? { from, to } : { to: piece }
  }),
}))

const RUN = [0.84, 1.86] as const
const FLIGHT = 0.12
const MOVE = [1.98, 2.24] as const
const WIRES = [2.2, 2.4] as const
const TRIP = { start: 2.22, draft: 2.4, check: 2.48, back: 2.56, again: 2.62, out: 2.7 }
const RESULT = [2.68, 2.98] as const

/* ------------------------------------------------------------------ geometry */

interface Metrics {
  line: number
  /** Start of every word in the line, and its width, in pixels. */
  x: number[]
  size: number
  slots: ({ x: number; y: number; scale: number } | null)[]
  rows: { right: number; y: number }[]
  doc: { x: number; y: number; w: number; h: number }
}

const reader = () => ({ x: viewport.w * (viewport.mobile ? 0.075 : 0.455), y: viewport.h * (viewport.mobile ? 0.475 : 0.27) })

/** When each word reaches the dot. */
const reached = (m: Metrics, i: number) => lerp(RUN[0], RUN[1], m.x[i] / m.line)

/** Where the finished prompt moves when it becomes the start of a workflow. */
function docShift(m: Metrics, t: number) {
  const k = ease.inOutCubic(unlerp(MOVE[0], MOVE[1], t))
  return viewport.mobile
    ? { x: 0, y: (viewport.h * 0.11 - m.doc.y) * k }
    : { x: (viewport.w * 0.0278 - m.doc.x) * k, y: (viewport.h * 0.5 - m.doc.h / 2 - m.doc.y) * k }
}

const nodes = (): { draft: Point; check: Point; result: Point } => {
  const { w, h, mobile } = viewport
  return mobile
    ? { draft: [w * 0.5, h * 0.585], check: [w * 0.5, h * 0.7], result: [w * 0.5, h * 0.775] }
    : { draft: [w * 0.67, h * 0.5], check: [w * 0.82, h * 0.5], result: [w * 0.9, h * 0.5] }
}

/** The rules between the four parts run on as wires. */
function wires(m: Metrics, t: number): { inputs: Wire[]; forth: Wire; back: Wire; out: Wire } {
  const { draft, check, result } = nodes()
  const { x, y } = docShift(m, Math.max(t, MOVE[1]))
  if (viewport.mobile) {
    // No room beside the text: they turn down the margin, side by side, and meet below.
    const bottom = m.doc.y + m.doc.h + y
    const inputs = m.rows.map((row, i) => {
      const lane = 4 * (m.rows.length - i)
      const [sx, sy] = [row.right + x, row.y + y]
      const [lx, turn] = [sx + lane, Math.min(lane, 9)]
      const corner: Piece = [[lx - turn, sy], [lx - turn * 0.45, sy], [lx, sy + turn * 0.45], [lx, sy + turn]]
      const drop = (draft[1] - bottom) * 0.62
      return wire(straight([sx, sy], [lx - turn, sy]), corner, straight([lx, sy + turn], [lx, bottom]), [[lx, bottom], [lx, bottom + drop], [draft[0], draft[1] - drop], draft])
    })
    const swing = viewport.w * 0.2
    return {
      inputs,
      forth: wire(straight(draft, check)),
      back: wire([check, [check[0] + swing, check[1] - 4], [draft[0] + swing, draft[1] + 4], draft]),
      out: wire(straight(check, result)),
    }
  }
  const inputs = m.rows.map((row) => {
    const start: Point = [row.right + x, row.y + y]
    return wire([start, [lerp(start[0], draft[0], 0.6), start[1]], [lerp(start[0], draft[0], 0.4), draft[1]], draft])
  })
  const arc = viewport.h * 0.25
  return {
    inputs,
    forth: wire(straight(draft, check)),
    back: wire([check, [check[0] - 8, check[1] - arc], [draft[0] + 8, draft[1] - arc], draft]),
    out: wire(straight(check, result)),
  }
}

/** The finished page: this very website, photographed. `scripts/stills.mjs` takes the picture. */
const photo = () => (viewport.mobile ? first.narrow : first.wide)
function cardAt(t: number) {
  const { w, h, mobile } = viewport
  const p = photo()
  const aspect = p.h / p.w
  const grow = ease.inOutCubic(unlerp(RESULT[0] + 0.06, RESULT[1], t))
  const full = mobile ? Math.min(w * 0.76, (h * 0.68) / aspect) : Math.min(w * 0.74, (h * 0.77) / aspect)
  const width = lerp(w * (mobile ? 0.16 : 0.09), full, grow)
  const height = width * aspect
  const { result } = nodes()
  // Grows out of the last wire, and never past the edge.
  const x = Math.min(lerp(result[0] + (mobile ? 0 : width / 2), w / 2, grow), w * 0.973 - width / 2)
  const y = Math.min(lerp(result[1] + (mobile ? height / 2 : 0), h * (mobile ? 0.53 : 0.535), grow), h * 0.975 - height / 2)
  return { x: x - width / 2, y: y - height / 2, width, full, aspect, open: ease.inOutCubic(unlerp(RESULT[0], RESULT[0] + 0.12, t)), grow }
}
/** Draws the page in its final size, long before it is needed: the first frame that shows a new picture always comes late. */
function print(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  const { full, aspect } = cardAt(RESULT[1])
  const ratio = Math.min(window.devicePixelRatio || 1, viewport.mobile ? 2 : 1.5)
  canvas.width = Math.round(full * ratio)
  canvas.height = Math.round(full * aspect * ratio)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  // Asking for a pixel makes the browser draw now and not when it shows.
  ctx.getImageData(0, 0, 1, 1)
}
/** Where the period belongs in the picture. It was left out of it on purpose. */
function period(t: number): PoseInput {
  const c = cardAt(t)
  const p = photo()
  return { x: c.x + p.x * c.width, y: c.y + p.y * c.width, r: Math.max(2, p.r * c.width) }
}

/* ------------------------------------------------------------------ scene */

export function Prompt({ project }: { project: Project }) {
  const id = sceneId(project)
  const metrics = useRef<Metrics | null>(null)
  const root = useRef<HTMLDivElement>(null)

  const measure = useCallback(() => {
    const el = root.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const doc = el.querySelector<HTMLElement>('[data-doc]')!
    const keep = doc.style.transform
    doc.style.transform = 'none'
    const chips = [...el.querySelectorAll<HTMLElement>('[data-word]')]
    const size = parseFloat(getComputedStyle(chips[0]).fontSize)
    const gap = size * 0.27
    const x: number[] = []
    let line = 0
    for (const chip of chips) {
      x.push(line)
      line += chip.offsetWidth + gap
    }
    const taken = new Set<HTMLElement>()
    const all = [...el.querySelectorAll<HTMLElement>('[data-slot]')]
    const slots = words.map(({ word }) => {
      const slot = all.find((s) => s.dataset.slot === word && !taken.has(s))
      if (!slot) return null
      taken.add(slot)
      const b = slot.getBoundingClientRect()
      return { x: b.left - box.left, y: b.top - box.top + b.height / 2, scale: parseFloat(getComputedStyle(slot).fontSize) / size }
    })
    const d = doc.getBoundingClientRect()
    const rows = [...el.querySelectorAll<HTMLElement>('[data-row]')].map((row) => {
      const b = row.getBoundingClientRect()
      return { right: b.right - box.left, y: b.top - box.top + 0.5 }
    })
    doc.style.transform = keep
    metrics.current = { line, x, size, slots, rows, doc: { x: d.left - box.left, y: d.top - box.top, w: d.width, h: d.height } }
  }, [])

  const frame = useCallback(
    (t: number) => {
      const el = root.current
      if (!el) return
      if (!metrics.current) measure()
      const m = metrics.current!
      const at = reader()
      const travel = unlerp(RUN[0], RUN[1], t) * m.line
      const slots = [...el.querySelectorAll<HTMLElement>('[data-slot]')]
      const landed = new Map<string, number>()

      // The line runs through the dot. Useful words fly to their place, the rest falls away.
      el.querySelectorAll<HTMLElement>('[data-word]').forEach((chip, i) => {
        const start = reached(m, i)
        const slot = m.slots[i]
        const k = unlerp(start, start + FLIGHT, t)
        let x = at.x + m.x[i] - travel
        let y = at.y
        let scale = 1
        let turn = 0
        let alpha = unlerp(RUN[0] - 0.2, RUN[0] - 0.1, t)
        if (k > 0 && slot) {
          // Drops out of the line at once, so the next word has room.
          const f = ease.inOutSine(k)
          x = lerp(at.x, slot.x, f)
          y = lerp(at.y, slot.y, ease.outCubic(k))
          scale = lerp(1, slot.scale, ease.outQuad(k))
          if (k >= 1) alpha = 0
        } else if (k > 0) {
          x = at.x - k * m.size * 1.35
          y = at.y + k * k * viewport.h * 0.3
          turn = -k * 50
          alpha = 1 - k
        }
        const hidden = alpha <= 0 || x > viewport.w * 1.05
        chip.style.visibility = hidden ? 'hidden' : 'visible'
        if (hidden) return
        chip.style.opacity = String(alpha)
        chip.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%) rotate(${turn.toFixed(1)}deg) scale(${scale.toFixed(4)})`
        chip.toggleAttribute('data-picked', k > 0 && !!slot)
      })
      words.forEach(({ word }, i) => {
        if (m.slots[i]) landed.set(word, reached(m, i) + FLIGHT)
      })
      for (const slot of slots) slot.style.visibility = t >= (landed.get(slot.dataset.slot!) ?? 0) ? 'visible' : 'hidden'

      // Each part gets its name and its connecting words when its first and last word arrive.
      el.querySelectorAll<HTMLElement>('[data-row]').forEach((row) => {
        const times = [...row.querySelectorAll<HTMLElement>('[data-slot]')].map((s) => landed.get(s.dataset.slot!)!)
        row.style.setProperty('--rule', String(ease.outCubic(unlerp(RUN[0] - 0.16, RUN[0] + 0.06, t))))
        row.style.setProperty('--name', String(unlerp(Math.min(...times) - 0.08, Math.min(...times), t)))
        row.style.setProperty('--glue', String(unlerp(Math.max(...times) - 0.07, Math.max(...times) + 0.01, t)))
      })

      const card = cardAt(t)
      const shift = docShift(m, t)
      const doc = el.querySelector<HTMLElement>('[data-doc]')!
      doc.style.transform = `translate(${shift.x.toFixed(1)}px, ${shift.y.toFixed(1)}px)`
      doc.style.opacity = String(1 - unlerp(0.15, 0.7, card.grow))

      const svg = el.querySelector<SVGSVGElement>('[data-graph]')!
      const drawn = unlerp(WIRES[0], WIRES[1], t)
      svg.style.display = drawn > 0 ? 'block' : 'none'
      if (drawn > 0) {
        const g = wires(m, t)
        const paths = svg.querySelectorAll<SVGPathElement>('path')
        const line = (path: SVGPathElement, route: Wire, k: number) => {
          path.setAttribute('d', route.d)
          path.style.strokeDasharray = `${clamp(k).toFixed(4)} 1`
        }
        g.inputs.forEach((route, i) => line(paths[i], route, ease.inOutSine(drawn)))
        line(paths[4], g.forth, unlerp(TRIP.draft - 0.02, TRIP.check, t))
        line(paths[5], g.back, unlerp(TRIP.check, TRIP.back, t))
        line(paths[6], g.out, unlerp(TRIP.again, TRIP.out, t))
        const { draft, check } = nodes()
        const seat = (name: string, [x, y]: Point, on: number, done: number) => {
          const node = svg.querySelector<SVGGElement>(`[data-node="${name}"]`)!
          node.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${ease.outCubic(on).toFixed(3)})`)
          node.style.setProperty('--done', ease.outCubic(done).toFixed(3))
        }
        seat('draft', draft, unlerp(WIRES[0], WIRES[1], t), unlerp(TRIP.draft, TRIP.draft + 0.05, t))
        seat('check', check, unlerp(TRIP.draft - 0.06, TRIP.check - 0.02, t), unlerp(TRIP.again, TRIP.again + 0.05, t))
        svg.style.opacity = String(1 - unlerp(0.1, 0.6, card.grow))
      }

      const page = el.querySelector<HTMLElement>('[data-card]')!
      page.style.visibility = card.open > 0 ? 'visible' : 'hidden'
      if (card.open > 0) {
        // Always as large as in the end: scaling is cheap, drawing the picture again for every size is not.
        page.style.width = `${card.full.toFixed(1)}px`
        page.style.height = `${(card.full * card.aspect).toFixed(1)}px`
        page.style.transform = `translate(${card.x.toFixed(1)}px, ${card.y.toFixed(1)}px) scale(${(card.width / card.full).toFixed(4)})`
        // The sheet comes out of the wire like out of a printer.
        const rest = `${((1 - card.open) * 100).toFixed(1)}%`
        page.style.clipPath = card.open >= 1 ? 'none' : viewport.mobile ? `inset(0 0 ${rest})` : `inset(0 ${rest} 0 0)`
      }
    },
    [measure],
  )

  useLayoutEffect(() => {
    const again = () => {
      metrics.current = null
    }
    void document.fonts.ready.then(again)
    return director.onMeasure(again)
  }, [])

  // The tall and the wide composition have their own picture.
  useLayoutEffect(() => {
    if (viewport.still) return
    const canvas = root.current!.querySelector<HTMLCanvasElement>('[data-card] canvas')!
    let side = ''
    let forget = () => {}
    const choose = () => {
      const now = viewport.mobile ? 'narrow' : 'wide'
      if (now === side) return
      side = now
      forget()
      forget = loadPicture(`/stills/first-${side}.webp`, (image) => print(canvas, image))
    }
    choose()
    const unwatch = director.onMeasure(choose)
    return () => {
      unwatch()
      forget()
    }
  }, [])

  const moves = useMemo(
    () => () => {
      const mine = () => {
        if (!metrics.current) measure()
        return metrics.current!
      }
      const radius = () => (viewport.mobile ? 8 : clamp(viewport.w * 0.0098, 10, 18))
      /** Sits in front of the line and nods at every word that passes. */
      const reading = (t: number): PoseInput => {
        const m = mine()
        const at = reader()
        const passed = unlerp(RUN[0], RUN[1], t) * m.line
        let i = 0
        while (i < m.x.length - 1 && m.x[i + 1] <= passed) i++
        const u = unlerp(m.x[i], m.x[i + 1] ?? m.line, passed)
        const nod = t > RUN[0] && t < RUN[1] ? Math.sin(Math.PI * u) : 0
        const r = radius()
        return { x: at.x - r * (viewport.mobile ? 1.5 : 2.2), y: at.y + m.size * 0.07 - nod * r * 0.95, r }
      }
      /** Runs along one wire. */
      const along = (pick: (g: ReturnType<typeof wires>) => Wire, from: number, to: number): DotMove => ({
        scene: id,
        from,
        to,
        ease: ease.inOutSine,
        path: (k) => {
          const [x, y] = pick(wires(mine(), lerp(from, to, k))).at(k)
          // It swells a little at every node, like a pulse.
          return { x, y, r: radius() * (1 + 0.45 * Math.max(0, 1 - 5 * Math.min(k, 1 - k))) }
        },
      })
      const now = () => director.time(id)
      const list: DotMove[] = [
        { scene: id, from: 0.72, to: RUN[0] - 0.02, pose: () => reading(RUN[0]), ease: ease.inOutSine, arc: 0.1 },
        { scene: id, from: RUN[0], to: RUN[1], path: (k) => reading(lerp(RUN[0], RUN[1], k)), ease: ease.linear },
        {
          scene: id,
          from: 2.0,
          to: TRIP.start - 0.01,
          pose: () => {
            const [x, y] = wires(mine(), now()).inputs[0].at(0)
            return { x, y, r: radius() * 1.45 }
          },
          ease: ease.inOutSine,
          arc: 0.12,
        },
        along((g) => g.inputs[0], TRIP.start, TRIP.draft),
        along((g) => g.forth, TRIP.draft, TRIP.check),
        along((g) => g.back, TRIP.check, TRIP.back),
        along((g) => g.forth, TRIP.back, TRIP.again),
        along((g) => g.out, TRIP.again, TRIP.out),
        { scene: id, from: TRIP.out, to: RESULT[1], pose: () => period(now()), ease: ease.inOutSine, arc: -0.18 },
      ]
      return list
    },
    [id, measure],
  )

  return (
    <World
      project={project}
      len={LEN}
      lenMobile={2.9}
      rest={REST}
      copy={[0.66, 1.92]}
      moves={moves}
      frame={frame}
      hard={HARD}
      still={() => {
        // The finished prompt ends with the dot.
        const box = root.current!.getBoundingClientRect()
        const mark = [...root.current!.querySelectorAll<HTMLElement>('[data-end]')].pop()!
        const b = mark.getBoundingClientRect()
        const size = parseFloat(getComputedStyle(mark).fontSize)
        return { x: b.left - box.left + size * 0.36, y: b.bottom - box.top - size * 0.5, r: size * 0.3 }
      }}
    >
      <div className={css.root} ref={root}>
        <p className="sr-only">A hurried request: “{REQUEST}”. The same request, sorted into four parts:</p>
        <div aria-hidden="true">
          {words.map(({ word, tail }, i) => (
            <span key={i} className={css.word} data-word>
              {word}
              <i>{tail}</i>
            </span>
          ))}
        </div>
        <dl className={css.doc} data-doc>
          {parts.map(({ label, pieces }) => (
            <div key={label} className={css.row} data-row>
              <dt>{label}</dt>
              <dd>
                {pieces.map((piece, i) =>
                  'from' in piece && piece.from ? (
                    <span key={i} data-slot={piece.from}>
                      {piece.to}
                    </span>
                  ) : (
                    <span key={i} className={css.glue}>
                      {piece.to.replace(/\.$/, '')}
                      {piece.to.endsWith('.') && <span data-end>.</span>}
                    </span>
                  ),
                )}
              </dd>
            </div>
          ))}
        </dl>
        <svg className={css.graph} data-graph aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <path key={i} pathLength={1} />
          ))}
          <g data-node="draft">
            <circle r="9" />
            <circle r="4.5" />
            <text>Draft</text>
          </g>
          <g data-node="check">
            <circle r="9" />
            <circle r="4.5" />
            <text>Check</text>
          </g>
        </svg>
        <div className={css.card} data-card>
          <canvas role="img" aria-label="The clean result: the first screen of this website." />
        </div>
      </div>
    </World>
  )
}
