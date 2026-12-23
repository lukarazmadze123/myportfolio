'use client'

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import geo from '@/content/geo.json'
import { Drawn } from '@/components/Drawn'
import type { Project } from '@/content/projects'
import streets from '@/content/streets.json'
import { director } from '@/engine/director'
import type { DotMove, PoseInput } from '@/engine/dot'
import { clamp, ease, lerp, lerpSize, unlerp } from '@/engine/math'
import { loadPicture } from '@/engine/picture'
import { viewport } from '@/engine/viewport'
import type { WipeTiming } from '@/engine/wipe'
import css from './Cake.module.css'
import { cut, drawShot, type Slice } from './cakeShot'
import { sceneId, World } from './World'
import world from './world.module.css'

const LEN = 3.96
const HARD = [0.95, 1.5, 2.26, 2.36, 2.7]
const TIMING: WipeTiming = { flood: [0, 0.5], open: [0.66, 1.06] }

/** Sections of the page, bottom to top, which is also how a cake is built. */
const LAYERS = [
  { id: 'footer', cake: 0.2, page: 0.13, face: 'var(--ink)', top: '#3d241c' },
  { id: 'branches', cake: 0.17, page: 0.2, face: '#efe2cf', top: '#f6ecdd' },
  { id: 'cakes', cake: 0.24, page: 0.32, face: 'var(--accent)', top: '#8f2c39' },
  { id: 'hero', cake: 0.25, page: 0.25, face: '#fbf0e2', top: '#fbf0e2' },
  { id: 'header', cake: 0.14, page: 0.1, face: '#ffffff', top: '#ffffff' },
] as const

const FALL = 0.17
const landing = (i: number) => 1.16 + i * 0.09
const CHERRY = { hover: 1.4, fall: 1.54, land: 1.62, settle: 1.74 }
const FLATTEN = [1.8, 2.08] as const
const DROP = { from: 2.16, to: 2.32 }
const PAGE_OUT = [2.16, 2.54] as const
const RIVER = [2.2, 2.62] as const
const ZOOM = [2.8, 3.02] as const
/** When each branch lights up. The last one lies at the other end of the map, so the way there takes longer. */
const HOPS = geo.city.districts.map((_, i) => (i < 8 ? DROP.to + i * 0.066 : [2.97, 3.06, 3.32][i - 8]))

/* ------------------------------------------------------------------ geometry */

const time = (id: string) => (viewport.still ? 1.77 : director.time(id))

/** The finished page, before it leaves. */
const pageSize = () => {
  const { w, h, mobile } = viewport
  return { width: 2 * (mobile ? w * 0.5 - 20 : Math.min(w * 0.22, h * 0.38)), height: h * (mobile ? 0.5 : 0.74) }
}

function cakeAt(t: number) {
  const { w, h, mobile } = viewport
  const page = pageSize()
  const k = ease.inOutCubic(unlerp(FLATTEN[0], FLATTEN[1], t))
  const out = ease.inOutCubic(unlerp(PAGE_OUT[0], PAGE_OUT[1], t))
  const rx0 = mobile ? w * 0.33 : Math.min(w * 0.18, h * 0.3)
  const rx = lerp(rx0, page.width / 2, k)
  const b = lerp(rx0 * 0.2, 0, k)
  // The finished page scrolls away upwards. On a phone that would cross the copy, so it leaves sideways.
  const cx = w * (mobile ? 0.5 + out * 1.05 : 0.705)
  const height = lerp(h * (mobile ? 0.34 : 0.5), page.height, k)
  // Every landing presses the stack a little.
  let press = 0
  for (let i = 0; i < LAYERS.length; i++) press += 0.035 * Math.sin(Math.PI * unlerp(landing(i), landing(i) + 0.075, t))
  press += 0.05 * Math.sin(Math.PI * unlerp(CHERRY.land, CHERRY.land + 0.09, t))
  const base = lerp(h * (mobile ? 0.86 : 0.8), h * (mobile ? 0.93 : 0.89), k) - (mobile ? 0 : out * h * 1.05)
  let y = base
  const layers = LAYERS.map((layer, i) => {
    const size = height * lerp(layer.cake, layer.page, k) * (1 - press)
    const bottom = y
    y -= size
    const fall = 1 - ease.inQuad(unlerp(landing(i) - FALL, landing(i), t))
    return { top: y, bottom, lift: fall * h * 1.05, shown: t > landing(i) - FALL }
  })
  return { cx, rx, b, k, layers, top: y, base, out }
}

type Shape = ReturnType<typeof cakeAt>
const bulge = (b: number, u: number) => b * Math.sqrt(Math.max(0, 1 - u * u))

function band({ cx, rx, b }: Shape, top: number, bottom: number, drip: number) {
  const f = (v: number) => v.toFixed(1)
  const arc = (y: number, back: boolean) => (back ? `A${f(rx)},${f(b)} 0 0 1 ${f(cx - rx)},${f(y)}` : `A${f(rx)},${f(b)} 0 0 0 ${f(cx + rx)},${f(y)}`)
  const start = `M${f(cx - rx)},${f(top)}${arc(top, false)}`
  if (drip < 0.4) return `${start}V${f(bottom)}${arc(bottom, true)}Z`
  // Icing runs down in uneven tongues.
  let d = `${start}V${f(bottom)}`
  for (let i = 0; i <= 96; i++) {
    const u = 1 - i / 48
    const tongue = 0.5 + 0.5 * Math.sin(u * 19 + Math.sin(u * 7.1) * 1.3 + 0.9)
    // Longer at the sides, so the word in the middle stays clear.
    d += `L${f(cx + u * rx)},${f(bottom + bulge(b, u) + drip * tongue ** 1.7 * (0.3 + 0.7 * u * u) * (0.8 + 0.3 * Math.sin(u * 4 + 1)))}`
  }
  return `${d}Z`
}

const { river, districts } = geo.city

function mapAt(t: number) {
  const { w, h, mobile } = viewport
  const z = ease.inOutSine(unlerp(ZOOM[0], ZOOM[1], t))
  const box = mobile ? { x: w * 0.5, y: h * 0.655, h: h * 0.52 } : { x: w * 0.7, y: h * 0.52, h: h * 0.72 }
  const scale = lerpSize(box.h / (mobile ? 16.5 : 13.6), box.h / 76, z)
  // Zoom towards the place that is next, not towards the middle of nowhere.
  const cx = lerp(mobile ? 1.1 : 1.6, 7.5, z)
  const cy = lerp(-3.1, -5.6, z)
  return { z, scale, at: (x: number, y: number) => ({ x: box.x + (x - cx) * scale, y: box.y + (y - cy) * scale }) }
}

/* ------------------------------------------------------------------ drawing */

const set = (el: Element, attrs: Record<string, string | number>) => {
  for (const key in attrs) el.setAttribute(key, typeof attrs[key] === 'number' ? (attrs[key] as number).toFixed(2) : (attrs[key] as string))
}

/** The icing on top, before the cake becomes a page. */
const dripOf = (i: number, height: number, k: number) => (LAYERS[i].id === 'header' ? (1 - k) * height * 0.66 : 0)

/** The part of the page that each layer shows: how far down it starts, and how much of it. */
const PARTS = LAYERS.map((layer, i) => ({ from: LAYERS.slice(i + 1).reduce((sum, { page }) => sum + page, 0), share: layer.page }))

function draw(t: number, el: HTMLElement, shot: HTMLImageElement | null, ink: string) {
  const svg = el.querySelector<SVGSVGElement>('[data-cake]')!
  const shape = cakeAt(t)
  const { cx, rx, b, k, layers } = shape
  const showCake = shape.out < 1 && t > landing(0) - FALL
  svg.style.display = showCake ? 'block' : 'none'
  const plate = el.querySelector<SVGSVGElement>('[data-plate]')!
  plate.style.display = svg.style.display
  const canvas = el.querySelector<HTMLCanvasElement>('[data-shot]')
  if (canvas) canvas.style.display = showCake && shot ? 'block' : 'none'
  if (showCake) {
    if (canvas && shot) {
      const slices = layers.map(({ top, bottom, lift, shown }, i): Slice => {
        const drip = dripOf(i, bottom - top, k)
        return { shown, top: top - lift, bottom: bottom - lift, ...PARTS[i], front: band(shape, top - lift, bottom - lift, drip), drip }
      })
      drawShot(canvas, shot, shape, slices, pageSize(), ink)
    }
    const groups = svg.querySelectorAll<SVGGElement>('[data-layer]')
    const type = clamp(rx / 260, 0.55, 1.3)
    groups.forEach((g, i) => {
      const { top, bottom, lift, shown } = layers[i]
      g.style.display = shown && !shot ? 'block' : 'none'
      if (!shown || shot) return
      g.setAttribute('transform', `translate(0 ${(-lift).toFixed(1)})`)
      const drip = dripOf(i, bottom - top, k)
      set(g.querySelector('[data-top]')!, { cx, cy: top, rx, ry: Math.max(b, 0.01) })
      set(g.querySelector('[data-face]')!, { d: band(shape, top, bottom, drip) })
      const height = bottom - top
      g.querySelectorAll<SVGPathElement>('[data-arc]').forEach((path) => {
        const y = top + height * Number(path.dataset.arc)
        const inset = 1 - Number(path.dataset.inset ?? 0)
        const half = rx * inset
        const rise = bulge(b, inset)
        path.setAttribute('d', `M${(cx - half).toFixed(1)},${(y + rise).toFixed(1)}A${rx.toFixed(1)},${b.toFixed(1)} 0 0 0 ${(cx + half).toFixed(1)},${(y + rise).toFixed(1)}`)
      })
      g.querySelectorAll<SVGGElement>('[data-u]').forEach((mark) => {
        const u = Number(mark.dataset.u)
        const y = top + height * Number(mark.dataset.v) + bulge(b, u)
        mark.setAttribute('transform', `translate(${(cx + u * rx).toFixed(1)} ${y.toFixed(1)}) scale(${(type * lerp(1, 1.45, k)).toFixed(3)})`)
      })
      g.querySelectorAll<SVGTextElement>('text').forEach((text) => {
        text.style.fontSize = `${(Number(text.dataset.size) * type).toFixed(1)}px`
      })
    })
    const spread = ease.outCubic(unlerp(1.0, 1.14, t)) * (1 - k)
    // Not down to nothing: the last of it would be a stray dash under the page.
    plate.style.opacity = String(unlerp(0.02, 0.3, spread))
    set(plate.firstElementChild!, { cx, cy: h2(shape), rx: rx * 1.28 * spread, ry: Math.max(0.01, b * 1.28 * spread) })
    const stem = svg.querySelector<SVGPathElement>('[data-stem]')!
    const c = cherry(t)
    const s = c.r / 17
    set(stem, { d: `M${c.x.toFixed(1)},${(c.y - c.r * 0.8).toFixed(1)}c${1 * s},${-16 * s} ${8 * s},${-32 * s} ${24 * s},${-40 * s}` })
    const grown = ease.outCubic(unlerp(CHERRY.settle, CHERRY.settle + 0.1, t)) * (1 - unlerp(DROP.from - 0.04, DROP.from, t))
    stem.style.strokeDasharray = `${grown.toFixed(3)} 1`
    // Its ends are round, so without any length it would still be a speck.
    stem.style.visibility = grown > 0.01 ? 'visible' : 'hidden'
  }

  const map = el.querySelector<SVGSVGElement>('[data-map]')!
  const open = unlerp(RIVER[0], RIVER[1], t)
  map.style.display = el.querySelector<HTMLElement>('[data-veil]')!.style.display = open > 0 ? 'block' : 'none'
  if (open <= 0) return
  const m = mapAt(t)
  let d = ''
  for (let i = 0; i < river.length; i++) {
    const p = m.at(river[i][0], river[i][1])
    d += `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`
  }
  map.querySelectorAll<SVGPathElement>('[data-river]').forEach((path) => {
    path.setAttribute('d', d)
    path.style.strokeDasharray = `${ease.inOutSine(open).toFixed(4)} 1`
    path.style.strokeWidth = `${(Number(path.dataset.river) * lerp(1, 0.5, m.z)).toFixed(2)}px`
  })
  const lines = map.querySelector<SVGPathElement>('[data-streets]')!
  const zero = m.at(0, 0)
  lines.setAttribute('transform', `matrix(${m.scale.toFixed(4)} 0 0 ${m.scale.toFixed(4)} ${zero.x.toFixed(2)} ${zero.y.toFixed(2)})`)
  lines.style.opacity = String(unlerp(RIVER[0] + 0.1, RIVER[1], t) * lerp(1, 0.55, m.z))
  const side = viewport.mobile ? 'narrow' : 'wide'
  const marks = map.querySelectorAll<SVGGElement>('[data-district]')
  marks.forEach((g, i) => {
    const p = m.at(districts[i].x, districts[i].y)
    const lit = clamp((t - HOPS[i]) / 0.035)
    const far = i >= 8
    g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`)
    g.style.opacity = String(far ? unlerp(ZOOM[0] + 0.06, ZOOM[1], t) : unlerp(RIVER[0] + 0.05, RIVER[0] + 0.14, t))
    set(g.querySelector('[data-seat]')!, { r: lerp(4.5, 9, ease.outCubic(lit)) * lerp(1, far ? 1 : 0.45, m.z) })
    g.toggleAttribute('data-lit', lit > 0)
    const label = g.querySelector<SVGTextElement>('text')!
    label.style.opacity = String(ease.outCubic(lit) * (far ? 1 : 1 - unlerp(0, 0.4, m.z)))
    const left = label.dataset[side] === 'left'
    label.setAttribute('text-anchor', left ? 'end' : 'start')
    label.setAttribute('x', String((left ? -1 : 1) * lerp(4, viewport.mobile ? 14 : 20, ease.outCubic(lit))))
  })
  const town = map.querySelector<SVGTextElement>('[data-town]')!
  const c = m.at(4.2, 1.2)
  set(town, { x: c.x + 14, y: c.y })
  town.style.opacity = String(unlerp(0.55, 0.95, m.z))
}

const h2 = ({ base, layers }: Shape) => (layers.length ? base + 8 : base)

/* ------------------------------------------------------------------ the dot */

const cherryRadius = () => (viewport.mobile ? 12 : 17)

/** Sitting on the icing, right in the middle. */
function cherry(t: number): PoseInput {
  const c = cakeAt(t)
  const r = cherryRadius()
  return { x: c.cx, y: c.top - r * lerp(0.7, 0.96, c.k), r }
}

/** Falls under gravity, squashes when it lands, hops once. */
function cherryFall(t: number): PoseInput {
  const now = lerp(CHERRY.fall, CHERRY.settle, t)
  const seat = cherry(now)
  const high = hover()
  if (now < CHERRY.land) {
    const f = unlerp(CHERRY.fall, CHERRY.land, now)
    return { ...seat, y: lerp(high.y, seat.y, f * f), sy: 1 + 0.12 * f, sx: 1 - 0.08 * f }
  }
  const hop = unlerp(CHERRY.land + 0.025, CHERRY.settle, now)
  const flat = Math.sin(Math.PI * unlerp(CHERRY.land, CHERRY.land + 0.035, now))
  return { ...seat, y: seat.y - 4 * hop * (1 - hop) * viewport.h * 0.035 + flat * seat.r * 0.2, sx: 1 + 0.2 * flat, sy: 1 - 0.24 * flat }
}

const hover = (): PoseInput => {
  const c = cakeAt(CHERRY.fall)
  return { x: c.cx, y: c.top - viewport.h * (viewport.mobile ? 0.1 : 0.17), r: cherryRadius() }
}

const seat = (i: number, t: number): PoseInput => {
  const p = mapAt(t).at(districts[i].x, districts[i].y)
  return { x: p.x, y: p.y, r: viewport.mobile ? 8 : 10 }
}

function moves(id: string): DotMove[] {
  const list: DotMove[] = [
    { scene: id, from: 1.08, to: CHERRY.hover, pose: hover, ease: ease.inOutSine, arc: 0.18 },
    { scene: id, from: CHERRY.fall, to: CHERRY.settle, path: cherryFall, ease: ease.linear },
    // From here it clings to the cake while that turns into the page.
    { scene: id, from: CHERRY.settle, to: CHERRY.settle + 0.001, pose: () => cherry(time(id)) },
    {
      scene: id,
      from: DROP.from,
      to: DROP.to,
      ease: ease.linear,
      path: (t) => {
        const a = cherry(DROP.from)
        const b = seat(0, DROP.to)
        return { x: lerp(a.x, b.x, ease.outQuad(t)), y: lerp(a.y, b.y, t) - 4 * t * (1 - t) * viewport.h * 0.1, r: lerp(a.r, b.r, t) }
      },
    },
  ]
  for (let i = 1; i < districts.length; i++) {
    const from = i === 8 ? HOPS[7] + 0.04 : HOPS[i - 1] + (i > 8 ? 0.03 : 0.012)
    const to = HOPS[i]
    list.push({
      scene: id,
      from,
      to,
      ease: ease.linear,
      path: (t) => {
        const now = lerp(from, to, t)
        const [a, b] = [seat(i - 1, now), seat(i, now)]
        const flight = Math.hypot(b.x - a.x, b.y - a.y)
        const k = ease.inOutSine(t)
        return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) - 4 * t * (1 - t) * (12 + flight * 0.26), r: a.r }
      },
    })
    list.push({ scene: id, from: to, to: to + 0.0005, pose: () => seat(i, time(id)) })
  }
  return list
}

/* ------------------------------------------------------------------ scene */

/** Which side of its mark a name is set on, so that none of them collide. */
const LEFT = {
  wide: ['Gldani', 'Dighomi', 'Saburtalo', 'Isani-Samgori', 'Mtskheta', 'Dusheti'],
  narrow: ['Gldani', 'Varketili', 'Isani-Samgori', 'Mtskheta', 'Dusheti', 'Gardabani'],
}

export function Cake({ project }: { project: Project }) {
  const id = sceneId(project)
  const dotMoves = useMemo(() => () => moves(id), [id])
  const src = project.screens[0]?.src
  const shot = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    if (!src) return
    return loadPicture(`/projects/${project.slug}/${src}`, (image) => {
      cut(image, pageSize(), PARTS)
      shot.current = image
    })
  }, [project, src])
  const frame = useCallback((t: number, el: HTMLElement) => draw(t, el, shot.current, project.world.ink), [project])
  return (
    <World
      project={project}
      len={LEN}
      lenMobile={3.1}
      rest={1.77}
      timing={TIMING}
      copy={[1.02, LEN]}
      place={css.sheet}
      moves={dotMoves}
      frame={frame}
      hard={HARD}
      still={() => cherry(1.77)}
      flood={
        <h2 className={world.selected}>
          <span>Selected work</span>
        </h2>
      }
    >
      <Drawn name={project.slug} />
      <svg className={css.svg} data-map aria-hidden="true">
        <path data-streets className={css.streets} d={streets.path} />
        <path data-river="11" className={css.bank} pathLength={1} />
        <path data-river="9" className={css.water} pathLength={1} />
        {districts.map(({ name }, i) => (
          <g key={name} data-district className={i >= 8 ? css.far : undefined}>
            <circle data-seat className={css.seat} />
            <text data-wide={LEFT.wide.includes(name) ? 'left' : 'right'} data-narrow={LEFT.narrow.includes(name) ? 'left' : 'right'} dy="0.32em">
              {name}
            </text>
          </g>
        ))}
        <text data-town className={css.town}>
          Tbilisi
        </text>
      </svg>
      <div className={css.veil} data-veil aria-hidden="true" />
      <p className="sr-only">Branches in {districts.map((d) => d.name).join(', ')}.</p>

      <svg className={css.svg} data-plate aria-hidden="true">
        <ellipse className={css.plate} />
      </svg>
      {src && <canvas className={css.shot} data-shot aria-hidden="true" />}
      <svg className={css.svg} data-cake aria-hidden="true">
        {LAYERS.map((layer) => (
          <g key={layer.id} data-layer className={css[layer.id]}>
            <ellipse data-top style={{ fill: layer.top }} />
            <path data-face style={{ fill: layer.face }} />
            <Section id={layer.id} />
          </g>
        ))}
        <path data-stem className={css.stem} pathLength={1} />
      </svg>
    </World>
  )
}

/** The page, typeset. Every line of text runs on an arc that becomes straight when the cake becomes a page. */
function Section({ id }: { id: (typeof LAYERS)[number]['id'] }) {
  const arc = (name: string, at: number, inset = 0) => <path id={`cake-${id}-${name}`} data-arc={at} data-inset={inset} className={css.guide} />
  const on = (name: string, text: string, size: number, offset = '50%', className?: string) => (
    <text data-size={size} className={className} textAnchor={offset === '50%' ? 'middle' : offset < '50%' ? 'start' : 'end'}>
      <textPath href={`#cake-${id}-${name}`} startOffset={offset}>
        {text}
      </textPath>
    </text>
  )
  if (id === 'header')
    return (
      <>
        {arc('line', 0.64)}
        {on('line', 'Tortini', 23)}
      </>
    )
  if (id === 'hero')
    return (
      <>
        {arc('line', 0.76)}
        {on('line', 'ტორტინი', 56)}
        <path data-arc="1" className={css.rule} />
      </>
    )
  if (id === 'cakes')
    return (
      <>
        {[-0.58, 0, 0.58].map((u, i) => (
          <g key={u} data-u={u} data-v={0.56} className={css.icon}>
            <path d={ICONS[i]} />
          </g>
        ))}
      </>
    )
  if (id === 'branches')
    return (
      <>
        {arc('a', 0.4)}
        {on('a', 'Gldani, Temka, Mukhiani, Dighomi', 14)}
        <path data-arc="0.53" data-inset="0.2" className={css.rule} />
        {arc('b', 0.78)}
        {on('b', 'Saburtalo, Didube, Varketili', 14)}
      </>
    )
  return (
    <>
      {arc('line', 0.6)}
      {on('line', 'Tortini', 17)}
    </>
  )
}

const ICONS = [
  // A whole cake.
  'M-22-14a22 6.5 0 0 0 44 0a22 6.5 0 0 0-44 0v24a22 6.5 0 0 0 44 0v-24M-22-3a22 6.5 0 0 0 44 0',
  // A slice.
  'M-25-3L18-17l8 11L-25-3v17l51-3v-17M-25 5l51-3',
  // A small one, in paper.
  'M-16-2l5 20h22l5-20M-18-2c-3-12 9-14 10-20c8 1 18 6 16 12c8 0 10 5 10 8c-9 4-27 4-36 0zM-5 1l2 17M5 1l-2 17',
]
