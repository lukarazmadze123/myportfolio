import evening from '@/content/evening.json'
import { loading } from '@/engine/loading'
import { stir } from '@/engine/loop'
import { composeAgain } from '@/engine/still'
import { viewport } from '@/engine/viewport'
import { Life, type Moving } from './life'
import { fetchPicture, Pane, quiet } from './pane'

/**
 * An evening over Tbilisi, rendered in Blender (scripts/blender/town.py). The sky and the town are two panes,
 * because the dot passes between them: it is the sun. What it lights up is worked in here. The lamps of the
 * town come on one after the other: there is a picture with all of them on and one with all of them off.
 *
 * The town is alive. Windows go dark and light again, the river moves, the lights of the bridge run along it, and
 * over all of it `life.ts` draws the people, the cars and the lamps that turn and blink.
 */
export interface Evening {
  /** Where the picture lies on the stage: its left and upper edge and its size, in pixels. */
  fit: { x: number; y: number; w: number; h: number }
  /** How far the town has moved down against the sky, in pixels. */
  drop: number
  /** The sun in pixels, and how strongly it glows. */
  sun: { x: number; y: number; glow: number }
  /** 1 is before the sunset, 0 is night. */
  day: number
  /** How many lamps are on. */
  lamps: number
  /** The town as a silhouette in front of the giant sun. */
  paper: number
  /** The tower in shares of the picture: left, right, tip and foot. */
  tower: [number, number, number, number]
}

/** The town is drawn anew so often while nothing but its own life moves in it. */
const FRAMES = 30
/** The moment that the composed picture shows. */
const STILL = 40

/** What the town and everything that moves in it have in common: where they are, and the light of the evening. */
const LIGHT = /* glsl */ `
/* From CSS pixels to the picture: scale and offset. */
uniform vec4 uFit;
uniform vec3 uSun;
uniform float uDay;
/* A little grain, as film has it. It also keeps the wide soft tones of the sky from breaking into steps. */
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - .5; }
float fromSun(vec2 px) { return length((px - uSun.xy) * uStage.z / uStage.y * vec2(.8, 1.12)); }
vec3 linear(vec3 c) { return pow(c, vec3(2.2)); }
/* Rolls off like film, so the glow never turns into a flat patch. */
vec3 film(vec3 c) { return pow(c * (1. + c * .2) / (1. + c * .62), vec3(1. / 2.2)); }
/* The air between here and the hills glows with the sun behind it. */
vec3 sinking(vec3 c, vec2 px, float near) {
  float d = fromSun(px);
  float far = 1. - smoothstep(.0, .34, near);
  return mix(c, vec3(.86, .27, .10) * (exp(-d * 5.) * .5 + exp(-d * 1.9) * .1), far * min(1., uSun.z) * .72);
}
`

const SKY = /* glsl */ `${LIGHT}
uniform sampler2D uPicture;
/* The colour of the scene before, which this sky goes on from. */
uniform vec3 uTop;
const vec3 EYE = vec3(.2126, .7152, .0722);
void main() {
  vec2 px = place();
  /* Above the picture the clouds go on as a mirror of it. */
  vec2 at = px * uFit.xy + uFit.zw;
  at.y = abs(at.y);
  vec3 c = linear(texture(uPicture, at).rgb);
  float cloud = dot(c, EYE);
  float down = px.y * uStage.z / uStage.y;
  c *= mix(.85, 1.6, uDay) * mix(.6, 1., smoothstep(.0, .5, down));
  float d = fromSun(px);
  /* Where the evening glows the blue gives way, or the two of them would turn violet. */
  c = mix(c, cloud * vec3(1.02, .84, .62), clamp(uSun.z * (exp(-d * 2.6) * 1.15 + exp(-d * 1.1) * .3), 0., .94));
  /* The clouds catch the light, the blue between them lets it through. */
  float body = .35 + cloud * 6.;
  c += uSun.z * body * (vec3(1., .33, .06) * exp(-d * 8.5) * 1.1 + vec3(1., .37, .09) * exp(-d * 3.4) * .3 + vec3(.8, .34, .13) * exp(-d * 1.5) * .05);
  c = mix(linear(uTop), c, smoothstep(.0, .24, down));
  outColor = vec4(film(c) + grain(gl_FragCoord.xy) * .014, 1.);
}`

const TOWN = /* glsl */ `${LIGHT}
uniform sampler2D uPicture;
/* The same town with every lamp off. */
uniform sampler2D uOff;
/* Red: town or sky. Green: how near it is. */
uniform sampler2D uMaps;
/* Red: what a light is (see town.py). Green: a number that sets every window apart. */
uniform sampler2D uIds;
uniform float uLamps;
uniform float uPaper;
uniform float uTime;
uniform vec4 uTower;
/* The picture in pixels. */
uniform vec2 uSize;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1.)), f.x), f.y);
}
float kindAt(vec2 at) { return floor(texture(uIds, at).r * 255. + .5); }

/* A window keeps its light most of the time and is dark for a spell now and then, each in a rhythm of its own. */
float window(float id, float group) {
  float seed = hash(vec2(id, group));
  float period = mix(14., 80., hash(vec2(group + 3.1, id)));
  float t = uTime / period + seed;
  float spell = floor(t);
  float now = step(.22, hash(vec2(seed * 57. + 1.3, spell)));
  float before = step(.22, hash(vec2(seed * 57. + 1.3, spell - 1.)));
  float on = mix(before, now, smoothstep(0., .6 / period, fract(t)));
  /* Somebody is watching television. */
  if (hash(vec2(group, id + 9.7)) < .045) on *= .65 + .35 * noise(vec2(uTime * 7., seed * 40.));
  return mix(.07, 1., on);
}

/* The lights of the bridge run along it in waves, as the real ones do. */
float wave(float u) {
  float a = pow(.5 + .5 * sin((u * 1.6 - uTime * .33) * 6.2831853), 5.);
  float b = pow(.5 + .5 * sin((u * 3.1 + uTime * .21) * 6.2831853), 9.);
  return .5 + .85 * a + .45 * b;
}

void main() {
  vec2 px = place();
  vec2 at = px * uFit.xy + uFit.zw;
  if (at.y < 0.) discard;
  vec2 known = texture(uMaps, at).rg;
  float solid = known.r, near = known.g;
  if (solid < .004) discard;
  vec2 code = floor(texture(uIds, at).rg * 255. + .5);
  float id = code.x;
  /* The river moves: water is looked up a little to the side, as long as it is water there too. */
  vec2 from = at;
  float glint = 1.;
  if (id == 190.) {
    vec2 ripple = vec2(noise(at * vec2(95., 430.) + vec2(uTime * .4, uTime * 1.3)), noise(at * vec2(150., 310.) - vec2(uTime * .55, uTime * .9))) - .5;
    vec2 moved = at + ripple * vec2(9., 2.2) / uSize;
    if (kindAt(moved) == 190.) from = moved;
    glint = 1. + ripple.x * ripple.y * 1.6;
  }
  vec3 night = linear(texture(uPicture, from).rgb) * glint;
  vec3 off = linear(texture(uOff, from).rgb);
  /* Quarter by quarter, and the tower from its foot to its tip. */
  float turn = .08 + .8 * noise(at * vec2(19., 23.));
  bool tower = at.x > uTower.x && at.x < uTower.y && at.y < uTower.w && at.y > uTower.z - .02;
  if (tower) turn = .1 + .42 * (uTower.w - at.y) / (uTower.w - uTower.z);
  /* A light switches on at its turn. The light the lamps throw on streets and walls comes up more evenly. */
  float sharp = smoothstep(turn - .035, turn + .035, uLamps * 1.12 - .06);
  float slow = smoothstep(.0, 1., uLamps * 1.25 - .25 * turn);
  /* Far lamps twinkle in the air that rises from the town. */
  if (id >= 180. && id < 190.) night *= .8 + .42 * noise(vec2(uTime * 2.6 + code.y * .37, code.y * 1.71));
  else if (id >= 200.) night *= wave((id - 200.) / 54.);
  /* A lamp that is not on yet stands no darker than what is round it. */
  bool lamp = id >= 180. && id != 190.;
  vec3 c = mix(off, night * 1.25, tower ? sharp : lamp ? max(sharp, slow * .8) : slow);
  if (id >= 1. && id < 180.) {
    /* A dark window keeps the colour of the wall it sits in, without its light. */
    vec3 dark = c * (1. - .82 * smoothstep(.04, .2, dot(night, vec3(.2126, .7152, .0722))));
    c = mix(dark, night * 1.25, sharp * window(id, code.y));
  }

  c *= mix(1., 1.9, uDay);
  c = sinking(c, px, near);
  c = mix(c, vec3(.0035, .0045, .004), uPaper);
  outColor = vec4(film(c) + grain(gl_FragCoord.xy) * .012, 1.) * solid;
}`

type Part = 'sky' | 'town'

interface Textures {
  form: 'wide' | 'tall'
  sky: WebGLTexture
  town: WebGLTexture
  off: WebGLTexture
  maps: WebGLTexture
  ids: WebGLTexture
  sheet: WebGLTexture
}

export class Dusk {
  private readonly again = () => {
    this.asked = ''
    this.textures = null
    this.life.forget()
    this.load()
  }
  private readonly panes: Record<Part, Pane> = { sky: new Pane(SKY, this.again), town: new Pane(TOWN, this.again) }
  private readonly life = new Life(LIGHT)
  private textures: Textures | null = null
  private asked = ''
  private last: Evening | null = null
  private painted = 0
  readonly sky = this.panes.sky.canvas
  readonly town = this.panes.town.canvas

  constructor(private readonly top: [number, number, number]) {}

  load() {
    const form = viewport.mobile ? 'tall' : 'wide'
    const start = async () => {
      if (!loading.done || this.asked === form) return
      stop()
      this.asked = form
      await quiet()
      try {
        const names = ['sky', 'town', 'off', 'maps', 'ids'].map((part) => `/views/dusk-${form}-${part}.webp`)
        const [pictures, sheet, moving] = await Promise.all([
          Promise.all(names.map((name) => fetchPicture(name))),
          fetchPicture('/views/life.webp', true),
          fetch(`/views/life-${form}.json`).then((answer) => answer.json() as Promise<Moving>),
        ])
        const [sky, town, off, maps, ids] = pictures
        const { sky: above, town: below } = this.panes
        const uploaded = {
          sky: above.upload(sky),
          town: below.upload(town),
          off: below.upload(off),
          maps: below.upload(maps),
          ids: below.upload(ids, 'exact'),
          sheet: below.upload(sheet, 'small'),
        }
        this.drop()
        if (Object.values(uploaded).every(Boolean)) this.textures = { form, ...(uploaded as Omit<Textures, 'form'>) }
        this.life.settle(moving)
        // Gives both canvases their size before anybody is there.
        for (const pane of Object.values(this.panes)) pane.begin()
        if (below.gl && !below.gl.isContextLost()) this.life.warm(below.gl)
        for (const picture of [...pictures, sheet]) picture.close()
        stir()
        composeAgain()
      } catch {
        // The words stand on a plain evening sky then, and the dot still goes down behind the edge of the page.
        this.asked = ''
      }
    }
    const stop = loading.subscribe(() => void start())
    void start()
    return stop
  }

  /** Gives back the pictures of the other composition. */
  private drop() {
    if (!this.textures) return
    const { sky, town, off, maps, ids, sheet } = this.textures
    this.panes.sky.gl?.deleteTexture(sky)
    for (const texture of [town, off, maps, ids, sheet]) this.panes.town.gl?.deleteTexture(texture)
    this.textures = null
  }

  private time() {
    return viewport.still ? STILL : (performance.now() / 1000) % 3600
  }

  draw(evening: Evening) {
    this.last = evening
    if (!this.textures) return
    const { fit, sun, day } = evening
    const pane = this.panes.sky
    const gl = pane.begin()
    if (gl) {
      pane.bind('uPicture', this.textures.sky, 0)
      gl.uniform4f(pane.spot('uFit'), 1 / fit.w, 1 / fit.h, -fit.x / fit.w, -fit.y / fit.h)
      gl.uniform3f(pane.spot('uSun'), sun.x, sun.y, sun.glow)
      gl.uniform1f(pane.spot('uDay'), day)
      gl.uniform3f(pane.spot('uTop'), ...this.top)
      pane.paint()
    }
    this.paintTown()
  }

  /** The town goes on living while nobody scrolls. Called every frame, it draws only as often as it needs to. */
  live() {
    if (performance.now() - this.painted >= 1000 / FRAMES - 4) this.paintTown()
  }

  private paintTown() {
    const { textures, last } = this
    if (!textures || !last) return
    const { fit, drop, sun, day, lamps, paper, tower } = last
    if (drop >= viewport.h) return
    const pane = this.panes.town
    const gl = pane.begin()
    if (!gl) return
    this.painted = performance.now()
    const time = this.time()
    const size = evening[textures.form]
    pane.bind('uPicture', textures.town, 0)
    pane.bind('uOff', textures.off, 1)
    pane.bind('uMaps', textures.maps, 2)
    pane.bind('uIds', textures.ids, 3)
    gl.uniform4f(pane.spot('uFit'), 1 / fit.w, 1 / fit.h, -fit.x / fit.w, -(fit.y + drop) / fit.h)
    gl.uniform3f(pane.spot('uSun'), sun.x, sun.y, sun.glow)
    gl.uniform1f(pane.spot('uDay'), day)
    gl.uniform1f(pane.spot('uLamps'), lamps)
    gl.uniform1f(pane.spot('uPaper'), paper)
    gl.uniform1f(pane.spot('uTime'), time)
    gl.uniform4f(pane.spot('uTower'), ...tower)
    gl.uniform2f(pane.spot('uSize'), size.w, size.h)
    pane.paint()
    this.life.draw(
      gl,
      { x: fit.x, y: fit.y + drop, w: fit.w, h: fit.h, picture: size.w },
      { time, lamps, day, paper, sun, ratio: pane.ratio },
      textures.sheet,
      textures.maps,
    )
  }
}
