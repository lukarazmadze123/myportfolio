/**
 * What moves in the evening over Tbilisi: people walking, cars with their lamps on, the red lamps of the television
 * tower, the big wheel and the funicular. The ways they take come from the Blender scene (scripts/blender/town.py),
 * their pictures from scripts/blender/walkers.py. Everything is a function of the time alone, so nothing has to be
 * remembered between frames.
 */
import evening from '@/content/evening.json'
import { seeded, unlerp } from '@/engine/math'
import { viewport } from '@/engine/viewport'

/** [across, down] in shares of the picture, pixels of the picture per metre, nearness, metres along, heading. */
type Point = [number, number, number, number, number, number]
interface Way {
  busy: number
  points: Point[]
}
export interface Moving {
  people: Way[]
  cars: Way[]
  beacons: [number, number][]
  wheel: { centre: [number, number]; across: [number, number]; up: [number, number] }
  rail: [number, number, number][]
}

/** Where the picture lies on the stage and how far it has moved down, in CSS pixels. */
export interface Place {
  x: number
  y: number
  w: number
  h: number
  /** Pixels of the picture it was rendered with. */
  picture: number
}

interface Walker {
  way: Way
  from: number
  /** Metres a second; backwards along the way when negative. */
  pace: number
  look: number
  /** Metres to the side of the way. */
  aside: number
  shade: number
}

const SHEET = evening.life
/** Seen from this far, people and cars are a few pixels: drawn a little larger than life, they can be made out. */
const PERSON = 1.35
const CAR = 1.15
/** x, y, w, h · the cell on the sheet or a colour · nearness, strength, kind, brightness */
const FLOATS = 12
const SPRITE = 0
const LIGHT = 1
const SHADOW = 2

const VERTEX = /* glsl */ `#version 300 es
layout(location = 0) in vec4 aBox;
layout(location = 1) in vec4 aWhat;
layout(location = 2) in vec4 aHow;
uniform vec3 uStage;
out vec2 vUv;
out vec2 vCorner;
out vec2 vPx;
flat out vec4 vWhat;
flat out vec4 vHow;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vPx = aBox.xy + corner * aBox.zw;
  vCorner = corner;
  vUv = mix(aWhat.xy, aWhat.zw, corner);
  vWhat = aWhat;
  vHow = aHow;
  vec2 clip = vPx * uStage.z / uStage.xy * 2. - 1.;
  gl_Position = vec4(clip.x, -clip.y, 0., 1.);
}`

/** `shared` is what the town's own shader and this one have in common: the light of the evening. */
const fragment = (shared: string) => /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uStage;
${shared}
uniform sampler2D uSheet;
uniform sampler2D uMaps;
uniform float uPaper;
in vec2 vUv;
in vec2 vCorner;
in vec2 vPx;
flat in vec4 vWhat;
flat in vec4 vHow;
out vec4 outColor;

void main() {
  vec2 at = vPx * uFit.xy + uFit.zw;
  if (at.y < 0. || at.y > 1.) discard;
  vec3 known = texture(uMaps, at).rgb;
  float near = vHow.x, strength = vHow.y, kind = vHow.z;
  /* Hidden behind whatever stands nearer than this. The feet and the shadow get more slack, or the ground they stand
     on would swallow them. Faint behind the glass of the bridge, the more the further. */
  float slack = kind > 1.5 ? .012 : mix(.004, .01, smoothstep(.75, 1., vCorner.y));
  if (known.g > near + slack) discard;
  strength *= 1. - .7 * smoothstep(.012, .09, known.b - near);
  float round_ = length(vCorner * 2. - 1.);
  if (kind > 1.5) {
    outColor = vec4(0., 0., 0., smoothstep(1., .15, round_) * strength);
    return;
  }
  if (kind > .5) {
    /* In front of the giant sun the town is a silhouette, lamps and all. */
    float shine = (exp(-round_ * round_ * 5.) + .25 * smoothstep(1., 0., round_)) * strength * (1. - uPaper);
    outColor = vec4(vWhat.rgb * shine, shine * .45);
    return;
  }
  vec4 picture = texture(uSheet, vUv);
  if (picture.a < .02) discard;
  vec3 c = linear(picture.rgb / picture.a) * vHow.w;
  c *= mix(1., 1.9, uDay);
  c = sinking(c, vPx, near);
  c = mix(c, vec3(.0035, .0045, .004), uPaper);
  float a = picture.a * strength;
  outColor = vec4(film(c) * a, a);
}`

export class Life {
  private program: WebGLProgram | null = null
  private spots: Record<string, WebGLUniformLocation | null> = {}
  private buffer: WebGLBuffer | null = null
  private shape: WebGLVertexArrayObject | null = null
  private data = new Float32Array(FLOATS * 2048)
  private count = 0
  private people: Walker[] = []
  private cars: Walker[] = []
  private moving: Moving | null = null

  constructor(private readonly shared: string) {}

  /** The graphics card has dropped everything. */
  forget() {
    this.program = this.buffer = this.shape = null
  }

  /** Puts people on the pavements and cars on the streets, the same ones every time. */
  settle(moving: Moving) {
    this.moving = moving
    const random = seeded(19)
    const fill = (ways: Way[], metres: number, most: number, one: (way: Way, from: number) => Walker) => {
      const all: Walker[] = []
      for (const way of ways) {
        const long = way.points[way.points.length - 1][4]
        const many = Math.floor((long * way.busy) / metres + random())
        for (let i = 0; i < many; i++) all.push(one(way, random() * long))
      }
      return thinned(all, most)
    }
    // Too many: every one of them has the same chance to stay.
    const thinned = (all: Walker[], most: number) => (all.length <= most ? all : all.filter(() => random() < most / all.length))
    this.people = fill(moving.people, 17, viewport.mobile ? 260 : 520, (way, from) => ({
      way,
      from,
      // A few have stopped to look at the river.
      pace: random() < 0.09 ? 0 : (random() < 0.5 ? -1 : 1) * (0.95 + random() * 0.55),
      look: Math.floor(random() * SHEET.people.outfits),
      aside: (random() - 0.5) * 1.8,
      shade: 0.75 + random() * 0.45,
    }))
    // The cars of one lane keep one pace and their distance, so that none drives through another.
    const cars: Walker[] = []
    for (const way of moving.cars) {
      const long = way.points[way.points.length - 1][4]
      const many = Math.min(Math.floor((long * way.busy) / 85 + random()), Math.floor(long / 14))
      const pace = 6.5 + random() * 4
      for (let i = 0; i < many; i++) {
        const from = ((i + random() * 0.5) * long) / many
        cars.push({ way, from, pace, look: Math.floor(random() * SHEET.cars.colors), aside: 0, shade: 0.85 + random() * 0.3 })
      }
    }
    this.cars = thinned(cars, viewport.mobile ? 70 : 150)
  }

  private add(x: number, y: number, w: number, h: number, a: number, b: number, c: number, d: number, near: number, strength: number, kind: number, light = 1) {
    if (x > viewport.w || y > viewport.h || x + w < 0 || y + h < 0 || strength <= 0) return
    if ((this.count + 1) * FLOATS > this.data.length) {
      const more = new Float32Array(this.data.length * 2)
      more.set(this.data)
      this.data = more
    }
    this.data.set([x, y, w, h, a, b, c, d, near, strength, kind, light], this.count++ * FLOATS)
  }

  private glow(x: number, y: number, w: number, h: number, [r, g, b]: readonly number[], strength: number, near = 1) {
    this.add(x - w / 2, y - h / 2, w, h, r, g, b, 0, near, strength, LIGHT)
  }

  /** Where somebody is after `s` metres of a way. */
  private along({ points }: Way, s: number) {
    let low = 0
    let high = points.length - 2
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (points[middle][4] <= s) low = middle
      else high = middle - 1
    }
    const a = points[low]
    const b = points[low + 1]
    const t = unlerp(a[4], b[4], s)
    const at = (i: number) => a[i] + (b[i] - a[i]) * t
    return { u: at(0), v: at(1), ppm: at(2), near: at(3), heading: a[5] }
  }

  private cell(strip: { cell: number[]; columns: number; top: number }, i: number, mirrored: boolean) {
    const [w, h] = strip.cell
    const [sheetW, sheetH] = SHEET.size
    const left = ((i % strip.columns) * w) / sheetW
    const top = (strip.top + Math.floor(i / strip.columns) * h) / sheetH
    const [u0, u1] = [left, left + w / sheetW]
    return mirrored ? [u1, top, u0, top + h / sheetH] : [u0, top, u1, top + h / sheetH]
  }

  /** A heading in degrees as one of the eight ways a figure can be turned, five of which are on the sheet. */
  private turned(heading: number) {
    const i = ((Math.round(heading / 45) % 8) + 8) % 8
    return i > 4 ? { index: 8 - i, mirrored: true } : { index: i, mirrored: false }
  }

  /** Works out where everything is at one moment. `lamps` is how much of the town has its light on. */
  private gather(place: Place, time: number, lamps: number) {
    const moving = this.moving!
    this.count = 0
    const scale = place.w / place.picture
    const on = (u: number, v: number) => [place.x + u * place.w, place.y + v * place.h] as const
    type Seen = { y: number; draw: () => void }
    const seen: Seen[] = []

    for (const walker of this.people) {
      const long = walker.way.points[walker.way.points.length - 1][4]
      const s = (((walker.from + walker.pace * time) % long) + long) % long
      const { u, v, ppm, near, heading } = this.along(walker.way, s)
      const metre = ppm * scale * PERSON
      if (metre * 1.75 < 2.6) continue
      const radians = (heading * Math.PI) / 180
      const [px, py] = on(u, v)
      // To the side of the way: across the screen when it leads away, up and down when it runs across.
      const x = px + Math.cos(radians) * walker.aside * ppm * scale
      const y = py + Math.sin(radians) * walker.aside * ppm * scale * 0.3
      if (x < -40 || x > viewport.w + 40 || y < -40 || y > viewport.h + 80) continue
      // Where a way ends, its walkers come out of the dark and go back into it.
      const fade = walker.pace ? Math.min(1, s / 1.5, (long - s) / 1.5) : 1
      const { index, mirrored } = this.turned(heading + (walker.pace < 0 ? 180 : 0))
      const { steps, headings, outfits, metres, ground } = SHEET.people
      // One walk cycle for every metre and a half of the way; the last picture of each row stands still.
      const step = walker.pace ? Math.floor(((((s * Math.sign(walker.pace)) / 1.5) % 1) + 1) * steps) % steps : steps
      const cell = this.cell(SHEET.people, ((walker.look % outfits) * headings + index) * (steps + 1) + step, mirrored)
      seen.push({
        y,
        draw: () => {
          this.add(x - metre * 0.42, y - metre * 0.12, metre * 0.84, metre * 0.26, 0, 0, 0, 0, near, 0.42 * fade, SHADOW)
          this.add(x - (metres[0] * metre) / 2, y - (metres[1] - ground) * metre, metres[0] * metre, metres[1] * metre,
            cell[0], cell[1], cell[2], cell[3], near, fade, SPRITE, walker.shade * (1.15 - 0.3 * lamps))
        },
      })
    }

    for (const car of this.cars) {
      const long = car.way.points[car.way.points.length - 1][4]
      const s = (((car.from + car.pace * time) % long) + long) % long
      const { u, v, ppm, near, heading } = this.along(car.way, s)
      const metre = ppm * scale * CAR
      if (metre * 4.3 < 3.5) continue
      const [x, y] = on(u, v)
      if (x < -80 || x > viewport.w + 80 || y < -60 || y > viewport.h + 60) continue
      const fade = Math.min(1, s / 6, (long - s) / 6)
      const radians = (heading * Math.PI) / 180
      // One metre ahead on the screen: distances away from the eye shrink to about a third.
      const [ax, ay] = [Math.sin(radians) * metre, -Math.cos(radians) * metre * 0.32]
      const { index, mirrored } = this.turned(heading)
      const { headings, colors, metres, ground } = SHEET.cars
      const cell = this.cell(SHEET.cars, (car.look % colors) * headings + index, mirrored)
      const wide = Math.abs(Math.sin(radians))
      seen.push({
        y,
        draw: () => {
          this.add(x - metre * 2.4, y - metre * 0.55, metre * 4.8, metre * 1.1, 0, 0, 0, 0, near, 0.5 * fade, SHADOW)
          this.glow(x + ax * 5.5, y + ay * 5.5, metre * (3 + 5 * wide), metre * (2.4 - wide), [1, 0.82, 0.56], 0.5 * lamps * fade, near)
          this.add(x - (metres[0] * metre) / 2, y - (metres[1] - ground) * metre, metres[0] * metre, metres[1] * metre,
            cell[0], cell[1], cell[2], cell[3], near, fade, SPRITE, car.shade * (1.15 - 0.3 * lamps))
          this.glow(x + ax * 2.1, y + ay * 2.1 - metre * 0.65, metre * 1.5, metre * 1.1, [1, 0.93, 0.78], 0.7 * lamps * fade * unlerp(-0.3, 0.4, -Math.cos(radians)), near)
          this.glow(x - ax * 2.1, y - ay * 2.1 - metre * 0.72, metre * 1.4, metre * 1.0, [1, 0.16, 0.08], 0.75 * lamps * fade * unlerp(-0.3, 0.4, Math.cos(radians)), near)
        },
      })
    }

    // The farther first, so that the nearer stand in front of them.
    seen.sort((a, b) => a.y - b.y)
    for (const one of seen) one.draw()

    // The wheel turns slowly and changes its colours, as it does at night.
    const { centre, across, up } = moving.wheel
    const reach = Math.hypot(across[0] * place.w, across[1] * place.h)
    const size = Math.min(10, Math.max(2.6, reach * 0.2))
    const colors = [[0.3, 0.66, 1], [1, 0.36, 0.56], [1, 0.95, 0.86]]
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2 + (time / 38) * Math.PI * 2
      const [x, y] = on(centre[0] + across[0] * Math.cos(a) + up[0] * Math.sin(a), centre[1] + across[1] * Math.cos(a) + up[1] * Math.sin(a))
      this.glow(x, y, size, size, colors[((i >> 1) + Math.floor(time / 2.4)) % 3], 0.95 * lamps)
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 8) * Math.PI * 2 + (time / 38) * Math.PI * 2
      const k = i < 8 ? 0.34 : 0.67
      const [x, y] = on(centre[0] + (across[0] * Math.cos(a) + up[0] * Math.sin(a)) * k, centre[1] + (across[1] * Math.cos(a) + up[1] * Math.sin(a)) * k)
      this.glow(x, y, size * 0.7, size * 0.7, colors[2], 0.6 * lamps)
    }

    // The red lamps of the tower, one after another.
    const red = Math.max(5, 11 * scale)
    moving.beacons.forEach(([u, v], i) => {
      const [x, y] = on(u, v)
      const phase = (time * 0.7 + i * 0.083) % 1
      this.glow(x, y, red, red, [1, 0.14, 0.09], phase < 0.45 ? 1 : 0.22)
    })

    // Two cars of the funicular, which pass each other half way.
    const run = 0.5 - 0.5 * Math.cos((time / 46) * Math.PI * 2)
    for (const t of [run, 1 - run]) {
      const k = t * (moving.rail.length - 1)
      const i = Math.min(moving.rail.length - 2, Math.floor(k))
      const [a, b] = [moving.rail[i], moving.rail[i + 1]]
      const [x, y] = on(a[0] + (b[0] - a[0]) * (k - i), a[1] + (b[1] - a[1]) * (k - i))
      const lamp = Math.max(4, a[2] * scale * 9)
      this.glow(x, y, lamp * 1.3, lamp, [1, 0.78, 0.42], 0.9)
    }
  }

  private link(gl: WebGL2RenderingContext) {
    const program = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment(this.shared)],
    ] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) console.error(gl.getProgramInfoLog(program))
    this.spots = Object.fromEntries(
      ['uStage', 'uFit', 'uSun', 'uDay', 'uPaper', 'uSheet', 'uMaps'].map((name) => [name, gl.getUniformLocation(program, name)]),
    )
    this.buffer = gl.createBuffer()
    this.shape = gl.createVertexArray()
    gl.bindVertexArray(this.shape)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    gl.bindVertexArray(null)
    return program
  }

  /** Gets the shader ready unseen: its first drawing would stop the picture for a moment. */
  warm(gl: WebGL2RenderingContext) {
    this.program ??= this.link(gl)
    gl.useProgram(this.program)
    gl.uniform3f(this.spots.uStage, 1, 1, 1)
    gl.bindVertexArray(this.shape)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, FLOATS), gl.STREAM_DRAW)
    gl.colorMask(false, false, false, false)
    gl.viewport(0, 0, 1, 1)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1)
    gl.colorMask(true, true, true, true)
    gl.bindVertexArray(null)
  }

  /** Draws over the town, on the canvas and with the blending it has left behind. */
  draw(
    gl: WebGL2RenderingContext,
    place: Place,
    look: { time: number; lamps: number; day: number; paper: number; sun: { x: number; y: number; glow: number }; ratio: number },
    sheet: WebGLTexture,
    maps: WebGLTexture,
  ) {
    if (!this.moving) return
    this.gather(place, look.time, look.lamps)
    if (!this.count) return
    this.program ??= this.link(gl)
    gl.useProgram(this.program)
    const { spots } = this
    gl.uniform3f(spots.uStage, gl.canvas.width, gl.canvas.height, look.ratio)
    gl.uniform4f(spots.uFit, 1 / place.w, 1 / place.h, -place.x / place.w, -place.y / place.h)
    gl.uniform3f(spots.uSun, look.sun.x, look.sun.y, look.sun.glow)
    gl.uniform1f(spots.uDay, look.day)
    gl.uniform1f(spots.uPaper, look.paper)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, sheet)
    gl.uniform1i(spots.uSheet, 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, maps)
    gl.uniform1i(spots.uMaps, 1)
    gl.bindVertexArray(this.shape)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.count * FLOATS), gl.STREAM_DRAW)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count)
    gl.bindVertexArray(null)
  }
}
