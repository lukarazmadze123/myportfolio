import geo from '@/content/geo.json'
import { lerp, seeded, unlerp } from '@/engine/math'

/**
 * Tbilisi, seen from the left bank near Avlabari and drawn on a poster of 1440 × 900 units.
 * The hills are the real skyline, from the terrain model. Everything on them is drawn here:
 * Narikala, the Mother of Georgia, the TV tower and the funicular stand where they stand in life.
 */

export type Tone =
  | 'far' | 'ridge' | 'steel' | 'hill' | 'slope' | 'fort' | 'statue' | 'tree' | 'quay' | 'river' | 'ripple'
  | 'wall0' | 'wall1' | 'wall2' | 'wall3' | 'shade' | 'roof0' | 'roof1' | 'glass' | 'trim' | 'post'

export interface Layer {
  /** 0 is the horizon, 1 is at the visitor's feet. */
  depth: number
  under: { tone: Tone; path: Path2D }[]
  /** Windows, in groups that switch on one after another. `at` runs from 0 to 1 through the evening. */
  lights: { at: number; path: Path2D }[]
  /** Posts, rails and bars that stand in front of the light. */
  over: { tone: Tone; path: Path2D }[]
}

type P = [number, number]

export const X = (azimuth: number) => (azimuth - 203) * (1440 / 102)
export const LEFT = -330
export const RIGHT = 1650

const poly = (path: Path2D, ...points: P[]) => {
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
  path.closePath()
}
const disc = (path: Path2D, x: number, y: number, r: number) => {
  path.moveTo(x + r, y)
  path.arc(x, y, r, 0, Math.PI * 2)
}
/** A straight bar of a given thickness between two points. */
const bar = (path: Path2D, [ax, ay]: P, [bx, by]: P, w: number, w2 = w) => {
  const l = Math.hypot(bx - ax, by - ay) || 1
  const [nx, ny] = [(-(by - ay) / l) / 2, ((bx - ax) / l) / 2]
  poly(path, [ax + nx * w, ay + ny * w], [bx + nx * w2, by + ny * w2], [bx - nx * w2, by - ny * w2], [ax - nx * w, ay - ny * w])
}

/* ------------------------------------------------------------------ hills */

/** Height of a band of the real skyline at a place on the poster. */
function crest(band: number, base: number, scale: number) {
  const { from, step, lines } = geo.skyline
  const line = lines[band]
  return (x: number) => {
    const i = (x / (1440 / 102) + 203 - from) / step
    const a = Math.max(0, Math.min(line.length - 1, Math.floor(i)))
    const b = Math.min(line.length - 1, a + 1)
    return base - lerp(line[a], line[b], Math.max(0, Math.min(1, i - a))) * scale
  }
}
export const farCrest = crest(3, 716, 30)
export const ridgeCrest = crest(2, 720, 36.7)
export const hillCrest = crest(1, 722, 22.5)
export const slopeCrest = crest(0, 684, 34)

function mass(line: (x: number) => number, floor: number, bushes?: { seed: number; r: [number, number]; gap: number }) {
  const path = new Path2D()
  path.moveTo(LEFT, floor)
  for (let x = LEFT; x <= RIGHT; x += 6) path.lineTo(x, line(x))
  path.lineTo(RIGHT, floor)
  path.closePath()
  if (bushes) {
    const random = seeded(bushes.seed)
    for (let x = LEFT; x < RIGHT; x += bushes.gap * (0.5 + random())) {
      const r = lerp(bushes.r[0], bushes.r[1], random() ** 2)
      disc(path, x, line(x) + r * 0.25, r)
    }
  }
  return path
}

/* ------------------------------------------------------------------ landmarks */

const marks = geo.skyline.marks
export const TOWER = { x: X(marks.tower.azimuth), y: ridgeCrest(X(marks.tower.azimuth)) + 3, h: 242 }
export const WHEEL = { x: X(273.4), y: ridgeCrest(X(273.4)) - 22, r: 21 }
export const TRACK: [P, P] = [[X(marks.funicular.azimuth) + 6, ridgeCrest(X(marks.funicular.azimuth)) + 4], [1150, 654]]

/** The TV tower: a shaft on a tripod, decks, a lattice and the mast. Also returns where its lamps are. */
function tower(steel: Path2D) {
  const { x, y } = TOWER
  bar(steel, [x, y + 6], [x, y - 124], 6.4, 4.6)
  bar(steel, [x - 33, y + 14], [x - 1, y - 114], 4.6, 3.4)
  bar(steel, [x + 19, y + 12], [x + 1, y - 114], 3.8, 3)
  for (const k of [0.3, 0.58, 0.8]) bar(steel, [lerp(x - 33, x - 1, k), lerp(y + 14, y - 114, k)], [lerp(x + 19, x + 1, k), lerp(y + 12, y - 114, k)], 1.5)
  steel.rect(x - 11.5, y - 118, 23, 4.4)
  steel.rect(x - 9, y - 126, 18, 5.6)
  steel.rect(x - 6.5, y - 131, 13, 3)
  for (const side of [-1, 1]) bar(steel, [x + 3.4 * side, y - 128], [x + 1.9 * side, y - 200], 1.1)
  for (let i = 0; i < 9; i++) {
    const [a, b] = [i / 9, (i + 1) / 9]
    const [wa, wb] = [lerp(3.4, 1.9, a), lerp(3.4, 1.9, b)]
    const [ya, yb] = [lerp(y - 128, y - 200, a), lerp(y - 128, y - 200, b)]
    bar(steel, [x - wa, ya], [x + wb, yb], 0.7)
    bar(steel, [x + wa, ya], [x - wb, yb], 0.7)
  }
  for (const [up, w] of [[152, 11], [174, 9.4], [200, 7]]) steel.rect(x - w / 2, y - up, w, 2.2)
  bar(steel, [x, y - 200], [x, y - 228], 2, 1.4)
  bar(steel, [x, y - 228], [x, y - TOWER.h], 1, 0.7)
}
export const TOWER_LAMPS: P[] = [
  ...[0.1, 0.3, 0.5, 0.7, 0.9].flatMap((k): P[] => [
    [lerp(TOWER.x - 33, TOWER.x - 1, k), lerp(TOWER.y + 14, TOWER.y - 114, k)],
    [TOWER.x, lerp(TOWER.y + 6, TOWER.y - 114, k)],
    [lerp(TOWER.x + 19, TOWER.x + 1, k), lerp(TOWER.y + 12, TOWER.y - 114, k)],
  ]),
  ...[-10, -5, 0, 5, 10].map((d): P => [TOWER.x + d, TOWER.y - 116]),
  ...[-7, 0, 7].map((d): P => [TOWER.x + d, TOWER.y - 123]),
  ...[136, 143, 150, 158, 166, 174, 182, 191, 200, 208, 216, 224, 232, 241].map((up): P => [TOWER.x, TOWER.y - up]),
]

/** Upper station of the funicular, with its arcade. */
function station(wall: Path2D, glass: Path2D, light: Path2D) {
  const x = X(marks.funicular.azimuth) - 14
  const y = ridgeCrest(x) + 7
  wall.rect(x - 24, y - 17, 48, 17)
  wall.rect(x - 6, y - 27, 13, 11)
  poly(wall, [x - 27, y - 17], [x - 21, y - 21], [x + 21, y - 21], [x + 27, y - 17])
  for (let i = -3; i <= 3; i++) {
    for (const path of [glass, light]) {
      path.moveTo(x + i * 6.6 - 2, y - 2)
      path.lineTo(x + i * 6.6 - 2, y - 9)
      path.arc(x + i * 6.6, y - 9, 2, Math.PI, 0)
      path.lineTo(x + i * 6.6 + 2, y - 2)
      path.closePath()
    }
  }
}

/** A Georgian church: nave, side roofs, a drum with narrow windows, a cone and a cross. */
function church(at: { wall: Path2D; shade: Path2D; roof: Path2D; glass: Path2D; light: Path2D }, x: number, y: number, s: number) {
  const p = (dx: number, dy: number): P => [x + dx * s, y - dy * s]
  poly(at.wall, p(-30, 0), p(-30, 27), p(0, 40), p(30, 27), p(30, 0))
  poly(at.shade, p(9, 0), p(9, 36), p(30, 27), p(30, 0))
  poly(at.roof, p(-33, 25.6), p(0, 40), p(33, 25.6), p(33, 28.6), p(0, 43.6), p(-33, 28.6))
  poly(at.wall, p(-11, 36), p(-11, 66), p(11, 66), p(11, 36))
  poly(at.shade, p(4, 38), p(4, 66), p(11, 66), p(11, 33))
  poly(at.roof, p(-13.4, 65), p(0, 91), p(13.4, 65))
  bar(at.roof, p(0, 90), p(0, 100), 1.2 * s)
  bar(at.roof, p(-2.8, 96.6), p(2.8, 96.6), 1.2 * s)
  for (const dx of [-7, -2.4, 2.4, 7]) for (const path of [at.glass, at.light]) path.rect(x + (dx - 0.9) * s, y - 61 * s, 1.8 * s, 14 * s)
  for (const dx of [-17, 0, 17]) for (const path of [at.glass, at.light]) path.rect(x + (dx - 1.4) * s, y - 20 * s, 2.8 * s, 11 * s)
}

/** Narikala climbs the slope: walls with teeth, seven towers and the church of Saint Nicholas behind them. */
function fortress(fort: Path2D, shade: Path2D) {
  const top = (x: number) => Math.min(slopeCrest(x), slopeCrest(x + 14), slopeCrest(x - 14)) - 15
  const towers = [152, 206, 252, 296, 338, 374, 408]
  for (let i = 0; i < towers.length - 1; i++) {
    for (let x = towers[i]; x < towers[i + 1]; x += 7) {
      const y = top(x + 3.5)
      fort.rect(x, y, 7.2, slopeCrest(x) - y + 12)
      fort.rect(x + 1.2, y - 3.4, 3.8, 4)
    }
  }
  towers.forEach((x, i) => {
    const w = [20, 16, 21, 17, 22, 16, 19][i]
    const y = top(x) - [13, 9, 17, 11, 19, 10, 15][i]
    fort.rect(x - w / 2, y, w, slopeCrest(x) - y + 14)
    shade.rect(x + w * 0.16, y, w * 0.34, slopeCrest(x) - y + 14)
    for (let k = 0; k < 4; k++) fort.rect(x - w / 2 + (k * w) / 3.6, y - 3.6, w / 6, 4)
  })
}

/** The Mother of Georgia: a bowl of wine for friends, a sword for the others. */
function statue(path: Path2D, x: number, y: number, h: number) {
  const p = (dx: number, dy: number): P => [x + dx * h, y - dy * h]
  poly(path, p(-0.14, -0.04), p(-0.12, 0.13), p(0.12, 0.13), p(0.14, -0.04))
  poly(path, p(-0.135, 0.12), p(-0.105, 0.42), p(-0.07, 0.64), p(-0.105, 0.78), p(-0.05, 0.83), p(0.05, 0.83), p(0.105, 0.78), p(0.07, 0.64), p(0.105, 0.42), p(0.135, 0.12))
  disc(path, x, y - 0.885 * h, 0.05 * h)
  poly(path, p(-0.055, 0.915), p(-0.06, 0.985), p(0.06, 0.985), p(0.055, 0.915))
  bar(path, p(-0.095, 0.77), p(-0.165, 0.6), 0.05 * h)
  bar(path, p(-0.165, 0.6), p(-0.05, 0.56), 0.045 * h)
  bar(path, p(-0.27, 0.68), p(0.02, 0.52), 0.022 * h)
  bar(path, p(0.095, 0.77), p(0.17, 0.64), 0.05 * h)
  bar(path, p(0.17, 0.64), p(0.165, 0.79), 0.042 * h)
  path.moveTo(x + 0.115 * h, y - 0.83 * h)
  path.arc(x + 0.165 * h, y - 0.83 * h, 0.05 * h, Math.PI, 0, true)
  path.closePath()
}

/* ------------------------------------------------------------------ houses */

interface Street {
  walls: Path2D[]
  shade: Path2D
  roofs: Path2D[]
  glass: Path2D
  trim: Path2D
  post: Path2D
  tree: Path2D
  lights: Path2D[]
}
const GROUPS = 14
const street = (): Street => ({
  walls: [0, 1, 2, 3].map(() => new Path2D()),
  shade: new Path2D(),
  roofs: [new Path2D(), new Path2D()],
  glass: new Path2D(),
  trim: new Path2D(),
  post: new Path2D(),
  tree: new Path2D(),
  lights: Array.from({ length: GROUPS }, () => new Path2D()),
})
const layerOf = (s: Street, depth: number): Layer => ({
  depth,
  under: [
    { tone: 'tree', path: s.tree },
    ...s.walls.map((path, i) => ({ tone: `wall${i}` as Tone, path })),
    { tone: 'glass', path: s.glass },
  ],
  lights: s.lights.map((path, i) => ({ path, at: (i + 0.5) / GROUPS })),
  over: [
    { tone: 'shade', path: s.shade },
    ...s.roofs.map((path, i) => ({ tone: `roof${i}` as Tone, path })),
    { tone: 'trim', path: s.trim },
    { tone: 'post', path: s.post },
  ],
})

/**
 * A house of the Old Town. Upper floors may carry an open wooden gallery with arches,
 * or a glazed one, the way they hang over the lanes of Kala and Sololaki.
 */
function house(s: Street, random: () => number, x: number, base: number, w: number, floors: number, k: number) {
  const fh = 27 * k
  const top = base - floors * fh - 7 * k
  const side = w * lerp(0.14, 0.3, random())
  const front = w - side
  s.walls[Math.floor(random() * 4)].rect(x, top, w, base - top + 40)
  s.shade.rect(x + front, top, side, base - top + 40)

  // Low tin roof with its eaves.
  const rise = lerp(8, 17, random()) * k
  const eave = 4 * k
  const roof = s.roofs[random() < 0.6 ? 0 : 1]
  if (random() < 0.24) {
    // Gable towards the river, with a round window.
    poly(s.walls[1], [x, top + 0.5], [x + front / 2, top - rise * 1.5], [x + front, top + 0.5])
    poly(roof, [x - eave, top + 1.4 * k], [x + front / 2, top - rise * 1.5 - 2.6 * k], [x + w - side * 0.4, top - rise * 1.5 - 2.6 * k], [x + w + eave, top + 1.4 * k], [x + front + eave * 0.4, top + 1.4 * k], [x + front / 2, top - rise * 1.5 + 0.8 * k], [x - eave * 0.2, top + 1.4 * k])
    disc(s.glass, x + front / 2, top - rise * 0.45, 2.4 * k)
  } else {
    poly(roof, [x - eave, top + 1], [x + front * 0.2, top - rise], [x + front, top - rise], [x + w + eave, top + 1])
    s.trim.rect(x - eave * 0.7, top, w + eave * 1.4, 1.5 * k)
  }
  if (random() < 0.6) roof.rect(x + front * lerp(0.3, 0.8, random()), top - rise - 6 * k, 5 * k, 9 * k)

  const style = random()
  for (let f = 0; f < floors; f++) {
    const y = top + 5 * k + f * fh
    const ground = f === floors - 1
    const gx = x + 4 * k
    const gw = front - 8 * k
    if (!ground && gw > 34 * k && ((style < 0.42 && f <= 1) || (style < 0.62 && f === 0))) gallery(s, random, gx, y, gw, fh, k)
    else if (!ground && gw > 30 * k && style > 0.8 && f === 0) glazed(s, random, gx, y, gw, fh, k)
    else if (ground && random() < 0.5) arcade(s, random, gx, y, gw, fh, k)
    else {
      const n = Math.max(1, Math.floor(gw / (15.5 * k)))
      for (let i = 0; i < n; i++) {
        const wx = gx + ((i + 0.5) * gw) / n - 3.3 * k
        s.glass.rect(wx, y + 5 * k, 6.6 * k, 13.5 * k)
        s.lights[Math.floor(random() * GROUPS)].rect(wx, y + 5 * k, 6.6 * k, 13.5 * k)
        s.trim.rect(wx - 1.2 * k, y + 3.4 * k, 9 * k, 1.5 * k)
        s.post.rect(wx + 2.9 * k, y + 5 * k, 0.8 * k, 13.5 * k)
        s.post.rect(wx, y + 9.4 * k, 6.6 * k, 0.8 * k)
      }
    }
  }
  // One narrow window in the shaded side.
  if (side > 14 * k) {
    s.glass.rect(x + front + side / 2 - 2.4 * k, top + 11 * k, 4.6 * k, 12 * k)
    s.lights[Math.floor(random() * GROUPS)].rect(x + front + side / 2 - 2.4 * k, top + 11 * k, 4.6 * k, 12 * k)
  }
}

function gallery(s: Street, random: () => number, x: number, y: number, w: number, h: number, k: number) {
  s.glass.rect(x, y, w, h - 3 * k)
  const group = s.lights[Math.floor(random() * GROUPS)]
  if (random() < 0.5) group.rect(x, y, w, h - 3 * k)
  else for (let i = 0; i < 3; i++) group.rect(x + w * (0.12 + i * 0.3), y + 4 * k, 7 * k, h - 9 * k)
  const wood = random() < 0.62 ? s.trim : s.post
  const n = Math.max(3, Math.round(w / (11.5 * k)))
  const gap = w / n
  for (let i = 0; i <= n; i++) wood.rect(x + i * gap - 0.8 * k, y, 1.6 * k, h - 2 * k)
  // Carved arches between the posts.
  for (let i = 0; i < n; i++) {
    const [a, b] = [x + i * gap, x + (i + 1) * gap]
    wood.moveTo(a, y - 0.5 * k)
    wood.lineTo(b, y - 0.5 * k)
    wood.lineTo(b, y + 6 * k)
    wood.quadraticCurveTo(b - gap * 0.08, y + 1.6 * k, (a + b) / 2, y + 1.6 * k)
    wood.quadraticCurveTo(a + gap * 0.08, y + 1.6 * k, a, y + 6 * k)
    wood.closePath()
  }
  wood.rect(x - 1 * k, y + h - 12 * k, w + 2 * k, 1.5 * k)
  for (let bx = x + 1.5 * k; bx < x + w; bx += 3 * k) wood.rect(bx, y + h - 11 * k, 0.9 * k, 8 * k)
  s.post.rect(x - 3 * k, y + h - 3.4 * k, w + 6 * k, 2.4 * k)
  for (let i = 0; i <= n; i += 2) poly(s.post, [x + i * gap - 1 * k, y + h - 1.4 * k], [x + i * gap + 1 * k, y + h - 1.4 * k], [x + i * gap, y + h + 4 * k])
}

function glazed(s: Street, random: () => number, x: number, y: number, w: number, h: number, k: number) {
  s.glass.rect(x, y, w, h - 9 * k)
  s.lights[Math.floor(random() * GROUPS)].rect(x, y, w, h - 9 * k)
  s.trim.rect(x - 2 * k, y + h - 9 * k, w + 4 * k, 6.4 * k)
  const n = Math.round(w / (6 * k))
  for (let i = 0; i <= n; i++) s.post.rect(x + (i * w) / n - 0.5 * k, y, (i % 3 ? 0.8 : 1.6) * k, h - 9 * k)
  for (const f of [0, 0.34, 0.68]) s.post.rect(x, y + f * (h - 9 * k), w, 0.9 * k)
}

function arcade(s: Street, random: () => number, x: number, y: number, w: number, h: number, k: number) {
  const n = Math.max(1, Math.round(w / (19 * k)))
  const group = s.lights[Math.floor(random() * GROUPS)]
  for (let i = 0; i < n; i++) {
    const cx = x + ((i + 0.5) * w) / n
    const r = 5.6 * k
    for (const path of random() < 0.6 ? [s.glass, group] : [s.glass]) {
      path.moveTo(cx - r, y + h + 2 * k)
      path.lineTo(cx - r, y + 10 * k)
      path.arc(cx, y + 10 * k, r, Math.PI, 0)
      path.lineTo(cx + r, y + h + 2 * k)
      path.closePath()
    }
  }
}

function tree(path: Path2D, random: () => number, x: number, y: number, k: number) {
  if (random() < 0.4) {
    // Cypress.
    const h = lerp(26, 46, random()) * k
    path.moveTo(x, y - h)
    path.quadraticCurveTo(x + 6.4 * k, y - h * 0.4, x + 3.6 * k, y)
    path.lineTo(x - 3.6 * k, y)
    path.quadraticCurveTo(x - 6.4 * k, y - h * 0.4, x, y - h)
    path.closePath()
    return
  }
  for (let i = 0; i < 4; i++) disc(path, x + (random() - 0.5) * 16 * k, y - (4 + random() * 15) * k, lerp(5, 9, random()) * k)
}

/** Fills a street with houses from one end of the poster to the other, leaving room for what else stands there. */
function build(s: Street, seed: number, k: number, base: (x: number) => number, floors: [number, number], free: P[]) {
  const random = seeded(seed)
  for (let x = LEFT; x < RIGHT; ) {
    const hole = free.find(([a, b]) => x >= a && x < b)
    if (hole) {
      x = hole[1]
      continue
    }
    const next = free.find(([a]) => a > x)
    const w = Math.min(lerp(56, 112, random()) * k, next ? Math.max(24 * k, next[0] - x) : Infinity)
    if (random() < 0.14) {
      tree(s.tree, random, x + 9 * k, base(x) + 4, k * 1.2)
      tree(s.tree, random, x + 21 * k, base(x) + 4, k * 1.2)
      x += 28 * k
      continue
    }
    house(s, random, x, Math.max(base(x), base(x + w)), w, Math.round(lerp(floors[0], floors[1], random())), k)
    x += w + (random() < 0.3 ? 5 * k : 0)
  }
}

/** The sulphur baths: brick domes with a lantern on each, and the minaret behind them. */
function baths(s: Street, x: number, y: number) {
  s.walls[2].rect(x + 162, y - 104, 10, 110)
  s.shade.rect(x + 168, y - 104, 4, 110)
  s.trim.rect(x + 158.5, y - 82, 17, 3)
  s.walls[2].rect(x + 163.5, y - 116, 7, 14)
  poly(s.roofs[0], [x + 162, y - 115], [x + 167, y - 131], [x + 172, y - 115])
  s.walls[3].rect(x - 6, y - 15, 232, 60)
  ;[[14, 15], [46, 19], [84, 15], [116, 18], [150, 14], [183, 18], [214, 13]].forEach(([dx, r], i) => {
    const wall = s.walls[i % 2 ? 2 : 3]
    wall.moveTo(x + dx - r, y - 14)
    wall.arc(x + dx, y - 14, r, Math.PI, 0)
    wall.closePath()
    s.shade.moveTo(x + dx + r * 0.25, y - 14)
    s.shade.arc(x + dx, y - 14, r, -Math.PI * 0.42, 0)
    s.shade.closePath()
    s.trim.rect(x + dx - 2.6, y - 14 - r - 6, 5.2, 6.6)
    s.glass.rect(x + dx - 1.2, y - 14 - r - 4.6, 2.4, 3.6)
    s.lights[(i * 5) % GROUPS].rect(x + dx - 1.2, y - 14 - r - 4.6, 2.4, 3.6)
  })
  for (let i = 0; i < 7; i++) {
    const cx = x + 14 + i * 32
    for (const path of i % 3 ? [s.glass, s.lights[(i * 3) % GROUPS]] : [s.glass]) {
      path.moveTo(cx - 5, y + 14)
      path.lineTo(cx - 5, y + 1)
      path.arc(cx, y + 1, 5, Math.PI, 0)
      path.lineTo(cx + 5, y + 14)
      path.closePath()
    }
  }
}

/* ------------------------------------------------------------------ bridge */

/** The Bridge of Peace: a net of steel and glass between two banks. `u` runs from -1 to 1 along it. */
export const BRIDGE = {
  x: (u: number) => 720 + u * 716,
  top: (u: number) => 866 - 88 * (1 - u * u) ** 0.78,
  bottom: (u: number) => 866 - 41 * (1 - u * u) ** 1.1,
  deck: (u: number) => 866 - 11 * (1 - u * u),
}
const CELLS = 84
const ROWS = 4
const knot = (i: number, v: number): P => {
  const u = Math.max(-1, Math.min(1, (i / CELLS) * 2 - 1))
  return [BRIDGE.x(u), lerp(BRIDGE.top(u), BRIDGE.bottom(u), v / ROWS)]
}

function bridge() {
  const [skin, net, edge, deck] = [new Path2D(), new Path2D(), new Path2D(), new Path2D()]
  const span = Array.from({ length: 121 }, (_, i) => (i / 120) * 2 - 1)
  poly(skin, ...span.map((u): P => [BRIDGE.x(u), BRIDGE.top(u)]), ...span.toReversed().map((u): P => [BRIDGE.x(u), BRIDGE.bottom(u)]))
  for (const line of [BRIDGE.top, BRIDGE.bottom]) span.forEach((u, i) => (i ? edge.lineTo(BRIDGE.x(u), line(u)) : edge.moveTo(BRIDGE.x(u), line(u))))
  for (let i = -ROWS; i <= CELLS; i += 2) {
    for (const way of [1, -1]) {
      const start = way > 0 ? i : i + ROWS
      for (let v = 0; v <= ROWS; v++) {
        const [x, y] = knot(start + way * v, v)
        if (v) net.lineTo(x, y)
        else net.moveTo(x, y)
      }
    }
  }
  poly(deck, [LEFT, 871], ...span.map((u): P => [BRIDGE.x(u), BRIDGE.deck(u)]), [RIGHT, 871], [RIGHT, 878], ...span.toReversed().map((u): P => [BRIDGE.x(u), BRIDGE.deck(u) + 6.5]), [LEFT, 878])
  for (const u of [-0.66, 0.66]) {
    const x = BRIDGE.x(u)
    poly(deck, [x - 17, 866], [x - 5, 912], [x + 5, 912], [x + 17, 866], [x + 11, 866], [x, 900], [x - 11, 866])
  }
  // Rail, and people on their way across.
  for (let u = -0.97; u < 0.97; u += 0.012) deck.rect(BRIDGE.x(u), BRIDGE.deck(u) - 8, 0.7, 9)
  span.forEach((u, i) => (i ? edge.lineTo(BRIDGE.x(u), BRIDGE.deck(u) - 8) : edge.moveTo(BRIDGE.x(u), BRIDGE.deck(u) - 8)))
  const lamps: P[] = []
  for (let v = 0; v <= ROWS; v++) for (let i = v % 2; i <= CELLS; i += 2) lamps.push(knot(i, v))
  return { skin, net, edge, deck, lamps }
}

/** Someone walking over the bridge, 16 units tall. */
export function walker(path: Path2D | CanvasRenderingContext2D, x: number, y: number, step: number) {
  const swing = Math.sin(step) * 2.6
  path.moveTo(x + 1.7, y - 14.2)
  path.arc(x, y - 14.2, 1.7, 0, Math.PI * 2)
  path.rect(x - 1.7, y - 12.2, 3.4, 6.4)
  for (const way of [1, -1]) {
    path.moveTo(x - 0.8, y - 6.4)
    path.lineTo(x + swing * way - 0.7, y)
    path.lineTo(x + swing * way + 0.9, y)
    path.lineTo(x + 1.2, y - 6.4)
    path.closePath()
  }
}

/* ------------------------------------------------------------------ the whole town */

export function planCity() {
  const far: Layer = { depth: 0.04, under: [{ tone: 'far', path: mass(farCrest, 1000) }], lights: [], over: [] }

  // Mtatsminda.
  const ridge = street()
  const steel = new Path2D()
  tower(steel)
  station(ridge.walls[0], ridge.glass, ridge.lights[1])
  church({ wall: ridge.walls[0], shade: ridge.shade, roof: ridge.roofs[0], glass: ridge.glass, light: ridge.lights[4] }, 1088, 594, 0.42)
  const track = new Path2D()
  bar(track, TRACK[0], TRACK[1], 1.3)
  bar(track, [TRACK[0][0] + 4, TRACK[0][1]], [TRACK[1][0] + 4, TRACK[1][1]], 1.3)
  const mtatsminda = layerOf(ridge, 0.16)
  mtatsminda.under.unshift({ tone: 'steel', path: steel }, { tone: 'ridge', path: mass(ridgeCrest, 1000, { seed: 5, r: [1.6, 4.4], gap: 7 }) }, { tone: 'wall1', path: track })

  const hill: Layer = { depth: 0.28, under: [{ tone: 'hill', path: mass(hillCrest, 1000, { seed: 11, r: [2, 6], gap: 8 }) }], lights: [], over: [] }

  // The fortress hill.
  const [fort, fortShade, mother, garden] = [new Path2D(), new Path2D(), new Path2D(), new Path2D()]
  const behind = street()
  church({ wall: behind.walls[1], shade: behind.shade, roof: behind.roofs[0], glass: behind.glass, light: behind.lights[2] }, 276, slopeCrest(276) + 2, 0.56)
  fortress(fort, fortShade)
  const mx = X(marks.mother.azimuth) + 4
  statue(mother, mx, slopeCrest(mx) + 1, 60)
  const random = seeded(23)
  for (let x = 140; x < 640; x += 13 + random() * 16) tree(garden, random, x, slopeCrest(x) + 26 + random() * 46, 0.8)
  const slope: Layer = {
    depth: 0.42,
    under: [
      ...layerOf(behind, 0).under.slice(1),
      { tone: 'roof0', path: behind.roofs[0] },
      { tone: 'statue', path: mother },
      { tone: 'slope', path: mass(slopeCrest, 1000, { seed: 17, r: [2.4, 7], gap: 11 }) },
      { tone: 'fort', path: fort },
      { tone: 'shade', path: fortShade },
      { tone: 'tree', path: garden },
    ],
    lights: [],
    over: [],
  }

  const bump = (x: number, at: number, wide: number) => Math.exp(-(((x - at) / wide) ** 2))
  const upper = street()
  build(upper, 31, 0.56, (x) => 676 - 30 * bump(x, 1100, 230) - 20 * bump(x, 660, 130) + 16 * bump(x, 330, 160), [2, 3], [[430, 480]])
  const middle = street()
  build(middle, 47, 0.78, (x) => 716 - 12 * bump(x, 980, 260) + 8 * bump(x, 300, 200), [2, 3], [[566, 636]])
  church({ wall: middle.walls[0], shade: middle.shade, roof: middle.roofs[0], glass: middle.glass, light: middle.lights[3] }, 601, 712, 1.06)
  const front = street()
  build(front, 71, 1, () => 762, [2, 4], [[96, 330]])
  baths(front, 102, 762)

  const quay = new Path2D()
  quay.rect(LEFT, 762, RIGHT - LEFT, 34)
  const quayShade = new Path2D()
  for (let x = LEFT; x < RIGHT; x += 38) quayShade.rect(x, 767, 2, 29)
  quayShade.rect(LEFT, 788, RIGHT - LEFT, 8)
  const lampPosts = new Path2D()
  const lampLights = new Path2D()
  for (let x = LEFT + 20; x < RIGHT; x += 76) {
    lampPosts.rect(x - 0.7, 744, 1.4, 19)
    lampPosts.rect(x - 4, 744, 8, 1.2)
    disc(lampPosts, x - 4, 747, 1.9)
    disc(lampPosts, x + 4, 747, 1.9)
    disc(lampLights, x - 4, 747, 2.2)
    disc(lampLights, x + 4, 747, 2.2)
  }
  const embankment = layerOf(front, 0.78)
  embankment.under.push({ tone: 'quay', path: quay }, { tone: 'shade', path: quayShade })
  embankment.over.push({ tone: 'post', path: lampPosts })
  embankment.lights.push({ at: 0.05, path: lampLights })

  // Two sets of ripples that slide past each other.
  const water = seeded(97)
  const ripples = [0, 1].map(() => {
    const path = new Path2D()
    for (let i = 0; i < 120; i++) {
      const y = 800 + 100 * water() ** 1.4
      const w = lerp(14, 70, water()) * unlerp(780, 900, y)
      path.rect(lerp(LEFT, RIGHT, water()), y, w, lerp(0.8, 1.8, unlerp(800, 900, y)))
    }
    return path
  })

  return { layers: [far, mtatsminda, hill, slope, layerOf(upper, 0.52), layerOf(middle, 0.64), embankment], ripples, bridge: bridge() }
}
export type City = ReturnType<typeof planCity>
