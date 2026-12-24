import { loading } from '@/engine/loading'
import { stir } from '@/engine/loop'
import { composeAgain } from '@/engine/still'
import { viewport } from '@/engine/viewport'
import { fetchPicture, Pane, quiet } from './pane'

/**
 * An evening over Tbilisi, rendered in Blender (scripts/blender/town.py). The sky and the town are two panes,
 * because the dot passes between them: it is the sun. What it lights up is worked in here. The lamps of the
 * town come on one after the other: there is a picture with all of them on and one with all of them off.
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

const LIGHT = /* glsl */ `
/* From CSS pixels to the picture: scale and offset. */
uniform vec4 uFit;
uniform vec3 uSun;
uniform float uDay;
uniform sampler2D uPicture;
const vec3 EYE = vec3(.2126, .7152, .0722);
/* A little grain, as film has it. It also keeps the wide soft tones of the sky from breaking into steps. */
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - .5; }
float fromSun(vec2 px) { return length((px - uSun.xy) * uStage.z / uStage.y * vec2(.8, 1.12)); }
vec3 linear(vec3 c) { return pow(c, vec3(2.2)); }
/* Rolls off like film, so the glow never turns into a flat patch. */
vec3 film(vec3 c) { return pow(c * (1. + c * .2) / (1. + c * .62), vec3(1. / 2.2)); }
`

const SKY = /* glsl */ `${LIGHT}
/* The colour of the scene before, which this sky goes on from. */
uniform vec3 uTop;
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
/* The same town with every lamp off. */
uniform sampler2D uOff;
/* Red: town or sky. Green: how near it is. */
uniform sampler2D uMaps;
uniform float uLamps;
uniform float uPaper;
uniform vec4 uTower;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1.)), f.x), f.y);
}

void main() {
  vec2 px = place();
  vec2 at = px * uFit.xy + uFit.zw;
  if (at.y < 0.) discard;
  vec2 known = texture(uMaps, at).rg;
  float solid = known.r, near = known.g;
  if (solid < .004) discard;
  vec3 night = linear(texture(uPicture, at).rgb);
  vec3 off = linear(texture(uOff, at).rgb);
  /* Quarter by quarter, and the tower from its foot to its tip. */
  float turn = .08 + .8 * noise(at * vec2(19., 23.));
  bool tower = at.x > uTower.x && at.x < uTower.y && at.y < uTower.w && at.y > uTower.z - .02;
  if (tower) turn = .1 + .42 * (uTower.w - at.y) / (uTower.w - uTower.z);
  vec3 c = mix(off, night * 1.25, smoothstep(turn - .035, turn + .035, uLamps * 1.12 - .06));

  c *= mix(1., 1.9, uDay);
  /* The air between here and the hills glows with the sun behind it. */
  float d = fromSun(px);
  float far = 1. - smoothstep(.0, .34, near);
  c = mix(c, vec3(.86, .27, .10) * (exp(-d * 5.) * .5 + exp(-d * 1.9) * .1), far * min(1., uSun.z) * .72);
  c = mix(c, vec3(.0035, .0045, .004), uPaper);
  outColor = vec4(film(c) + grain(gl_FragCoord.xy) * .012, 1.) * solid;
}`

type Part = 'sky' | 'town'

export class Dusk {
  private readonly again = () => {
    this.asked = ''
    this.load()
  }
  private readonly panes: Record<Part, Pane> = { sky: new Pane(SKY, this.again), town: new Pane(TOWN, this.again) }
  private textures: { form: string; sky: WebGLTexture; town: WebGLTexture; off: WebGLTexture; maps: WebGLTexture } | null = null
  private asked = ''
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
        const [sky, town, off, maps] = await Promise.all(['sky', 'town', 'off', 'maps'].map((part) => fetchPicture(`/views/dusk-${form}-${part}.webp`)))
        const [a, b, c, d] = [this.panes.sky.upload(sky), this.panes.town.upload(town), this.panes.town.upload(off), this.panes.town.upload(maps)]
        if (a && b && c && d) this.textures = { form, sky: a, town: b, off: c, maps: d }
        // Gives both canvases their size before anybody is there.
        for (const pane of Object.values(this.panes)) pane.begin()
        for (const picture of [sky, town, off, maps]) picture.close()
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

  draw({ fit, drop, sun, day, lamps, paper, tower }: Evening) {
    if (!this.textures) return
    for (const part of ['sky', 'town'] as const) {
      const pane = this.panes[part]
      const gl = pane.begin()
      if (!gl) continue
      const down = part === 'town' ? drop : 0
      if (down >= viewport.h) continue
      pane.bind('uPicture', this.textures[part], 0)
      gl.uniform4f(pane.spot('uFit'), 1 / fit.w, 1 / fit.h, -fit.x / fit.w, -(fit.y + down) / fit.h)
      gl.uniform3f(pane.spot('uSun'), sun.x, sun.y, sun.glow)
      gl.uniform1f(pane.spot('uDay'), day)
      if (part === 'sky') gl.uniform3f(pane.spot('uTop'), ...this.top)
      else {
        pane.bind('uOff', this.textures.off, 1)
        pane.bind('uMaps', this.textures.maps, 2)
        gl.uniform1f(pane.spot('uLamps'), lamps)
        gl.uniform1f(pane.spot('uPaper'), paper)
        gl.uniform4f(pane.spot('uTower'), ...tower)
      }
      pane.paint()
    }
  }
}
