import data from '@/content/map.json'
import { loading } from '@/engine/loading'
import { stir } from '@/engine/loop'
import { viewport } from '@/engine/viewport'
import { fetchPicture, quiet } from './pane'

/**
 * The travel map in WebGL: the ground from real heights with the pictures Blender rendered of it, the landmarks
 * and the houses that stand on it, the road, and a sky. Lengths are kilometres: x east, y north, z up.
 * scripts/build-map.mjs and scripts/blender/map.py make everything in public/map/.
 */

/** What one frame shows. */
export interface Shot {
  /** World to screen, column by column. */
  matrix: Float32Array
  /** Screen back to world, for the sky. */
  back: Float32Array
  eye: [number, number, number]
  /** How far the camera is from what it looks at. The haze follows it. */
  far: number
  /** How far along the road the visitor has come, in km. */
  travelled: number
  /** Darkness where the words stand, and under the links of the header. */
  shade: { words: number; links: number }
}

const { xs, ys, exag, sheets, route } = data

/** How far up the walls of a house go before the roof begins, as a share of its height. */
const EAVE = 0.68

/* ------------------------------------------------------------------ shaders */

const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform vec3 uEye;
uniform float uFar;
const vec3 SUN = vec3(-0.3695, -0.7925, 0.4848);
const vec3 COOL = vec3(.705, .79, .87);
const vec3 WARM = vec3(.93, .855, .745);
/* The air between here and there, bluer away from the sun and warmer towards it. */
vec3 airColor(vec3 dir) {
  float toward = max(dot(normalize(dir.xy + 1e-4), normalize(SUN.xy)), 0.);
  return mix(COOL, WARM, pow(toward, 3.) * .8);
}
vec3 haze(vec3 color, vec3 world) {
  vec3 d = world - uEye;
  float far = max(length(d) - uFar * .85, 0.);
  float amount = 1. - exp(-far / (uFar * 2.4));
  /* It lies thicker in the valleys. */
  amount *= mix(1., .72, smoothstep(1., 6., world.z));
  return mix(color, airColor(d), clamp(amount, 0., .94));
}
`

const GRAIN = /* glsl */ `
/* Value noise; the hash has no sine in it, which would weave a pattern this far from the origin. */
float speck(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(speck(i), speck(i + vec2(1, 0)), f.x), mix(speck(i + vec2(0, 1)), speck(i + 1.), f.x), f.y);
}
`

const TERRAIN_VS = /* glsl */ `
in vec2 aAt;
uniform sampler2D uHeights;
uniform mat4 uView;
uniform float uExag;
uniform int uWide;
out vec3 vWorld;
void main() {
  vec2 code = texelFetch(uHeights, ivec2(gl_VertexID % uWide, gl_VertexID / uWide), 0).rg * 255.;
  vWorld = vec3(aAt, (code.x * 256. + code.y) / 1000. * uExag);
  gl_Position = uView * vec4(vWorld, 1.);
}`

const TERRAIN_FS = /* glsl */ `
in vec3 vWorld;
uniform sampler2D uSouth, uNorth, uOuter;
uniform vec4 uBoxSouth, uBoxNorth, uBoxOuter;
out vec4 outColor;
${GRAIN}
vec3 sheet(sampler2D picture, vec4 box, vec2 p) {
  vec2 at = (p - box.xy) / (box.zw - box.xy);
  return texture(picture, vec2(at.x, 1. - at.y)).rgb;
}
float within(vec4 box, vec2 p, float soft) {
  vec2 d = min(p - box.xy, box.zw - p);
  return clamp(min(d.x, d.y) / soft, 0., 1.);
}
void main() {
  vec2 p = vWorld.xy;
  vec3 color = sheet(uOuter, uBoxOuter, p);
  vec3 south = sheet(uSouth, uBoxSouth, p);
  vec3 north = sheet(uNorth, uBoxNorth, p);
  vec4 both = vec4(uBoxSouth.xy, uBoxNorth.zw);
  color = mix(color, mix(south, north, smoothstep(58.4, 59.6, p.y)), within(both, p, 2.5));
  /* Close up the pictures run out of detail: a fine grain of stones and tufts stands in for it. */
  float near = 1. - smoothstep(2.5, 9., length(vWorld - uEye));
  /* Turned, so its squares do not line up with anything. */
  vec2 r = mat2(.8, .6, -.6, .8) * p;
  if (near > 0.) color *= 1. + near * ((grain(r * 41.) - .5) * .15 + (grain(p * 13.) - .5) * .16);
  /* On a steep slope a picture taken from above is drawn out into streaks: layers of rock break them up. */
  vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float steep = smoothstep(.25, .7, 1. - abs(face.z)) * (1. - smoothstep(6., 18., length(vWorld - uEye)));
  if (steep > 0.) color *= 1. + steep * (grain(vec2((p.x + p.y) * 9., vWorld.z * 55.)) - .5) * .22;
  color = haze(color, vWorld);
  /* Where the map ends it goes over into the air. */
  color = mix(airColor(vWorld - uEye), color, smoothstep(0., 1., within(uBoxOuter, p, 16.)));
  outColor = vec4(color, 1.);
}`

/** What stands on the map is lit here, the way Blender lit the ground: a low warm sun and the blue sky. */
const LIGHT = /* glsl */ `
vec3 lit(vec3 albedo, vec3 n, float height) {
  vec3 a = pow(albedo, vec3(2.2));
  vec3 light = vec3(1., .84, .64) * 1.36 * max(dot(n, SUN), 0.) + vec3(.36, .52, .86) * .62 * (.5 + .5 * n.z) + vec3(.1, .09, .07) * (.5 - .5 * n.z);
  /* A little darker at its foot, where it meets the ground. */
  light *= mix(.72, 1., smoothstep(0., .09, height));
  return pow(clamp(a * light, 0., 1.), vec3(1. / 2.2));
}
`

const MARK_VS = /* glsl */ `
in vec3 aPosition;
in vec3 aNormal;
in vec3 aColor;
uniform mat4 uView;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
void main() {
  vWorld = aPosition * .005;
  vNormal = aNormal;
  vColor = aColor;
  gl_Position = uView * vec4(vWorld, 1.);
}`

const MARK_FS = /* glsl */ `
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
out vec4 outColor;
${LIGHT}
${GRAIN}
void main() {
  vec3 n = normalize(vNormal);
  /* Stone and grass are never one flat colour. Walls are speckled along and up, the rest as seen from above. */
  vec2 p = abs(n.z) < .6 ? vec2(dot(vWorld.xy, vec2(-n.y, n.x)), vWorld.z) : vWorld.xy;
  vec3 albedo = vColor * (1. + (grain(p * 46.) - .5) * .17 + (grain(p * 13.) - .5) * .15);
  /* The walls of churches and forts are stone laid in courses, which shows once they are close enough. */
  float warm = vColor.r - vColor.b;
  if (vColor.r > .5 && warm > .08 && warm < .4 && abs(n.z) < .4) {
    float course = vWorld.z / .0135;
    float along = dot(vWorld.xy, vec2(-n.y, n.x)) / .03 + floor(course) * .5;
    float clear = 1. - smoothstep(.3, .7, fwidth(course) + fwidth(along));
    float mortar = 1. - step(.13, fract(course)) * step(.07, fract(along));
    albedo *= 1. + clear * ((speck(vec2(floor(course), floor(along))) - .5) * .22 - mortar * .17);
  }
  outColor = vec4(haze(lit(albedo, n, 1.), vWorld), 1.);
}`

const HOUSE_VS = /* glsl */ `
const float EAVE = ${EAVE};
in vec3 aCorner;
in vec3 aSide;
in vec4 aPlace; /* x, y, z, width */
in vec4 aShape; /* depth, height, angle, kind */
uniform mat4 uView;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out float vUp;
/* Across the wall, up it, and whether it is a wall at all. */
out vec3 vWall;
const vec3 ROOFS[5] = vec3[](vec3(.69, .35, .26), vec3(.79, .77, .73), vec3(.83, .76, .62), vec3(.52, .56, .57), vec3(.42, .34, .30));
const vec3 WALLS[5] = vec3[](vec3(.86, .80, .72), vec3(.90, .88, .83), vec3(.78, .66, .52), vec3(.82, .80, .77), vec3(.79, .71, .63));
void main() {
  float c = cos(aShape.z), s = sin(aShape.z);
  mat2 turn = mat2(c, s, -s, c);
  /* Ten and more: a block with a flat roof, whose walls go all the way up. */
  bool level = aShape.w > 9.5;
  int kind = int(aShape.w + .5) % 10;
  vec3 size = vec3(aPlace.w, aShape.x, aShape.y);
  vec3 corner = aCorner;
  if (level) corner.z = min(corner.z, EAVE) / EAVE;
  vec3 p = corner * size;
  bool roof = aSide.z > .1;
  vWall = vec3(abs(aSide.x) > .5 ? p.y : p.x, p.z, roof ? 0. : 1.);
  p.xy = turn * p.xy;
  vWorld = aPlace.xyz + p;
  vec3 n = level && roof ? vec3(0., 0., 1.) : normalize(aSide / size);
  vNormal = vec3(turn * n.xy, n.z);
  vColor = roof ? ROOFS[kind] : WALLS[kind];
  vUp = p.z;
  gl_Position = uView * vec4(vWorld, 1.);
}`

const HOUSE_FS = /* glsl */ `
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in float vUp;
in vec3 vWall;
out vec4 outColor;
${LIGHT}
void main() {
  /* Windows, once they are large enough on the screen to be windows and not noise. */
  vec2 cell = vWall.xy / vec2(.0078, .0068);
  float clear = vWall.z * (1. - smoothstep(.3, .65, fwidth(cell.x) + fwidth(cell.y)));
  vec2 f = fract(cell);
  float window = step(.27, f.x) * step(f.x, .73) * step(.3, f.y) * step(f.y, .8);
  vec3 color = mix(vColor, vec3(.22, .25, .29), window * clear * .85);
  outColor = vec4(haze(lit(color, normalize(vNormal), vUp * 3.), vWorld), 1.);
}`

/** Trees: one shape for leaves and one for pines, each turned and shaded in its own way. */
const TREE_VS = /* glsl */ `
in vec3 aCorner;
in vec3 aSide;
in vec4 aPlace; /* x, y, z, height */
uniform mat4 uView;
uniform vec3 uLeaf;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out float vUp;
void main() {
  float chance = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
  float c = cos(chance * 6.283), s = sin(chance * 6.283);
  mat2 turn = mat2(c, s, -s, c);
  vec3 p = aCorner * aPlace.w;
  p.xy = turn * p.xy;
  vWorld = aPlace.xyz + p;
  vNormal = vec3(turn * aSide.xy, aSide.z);
  vColor = uLeaf * (.78 + .44 * fract(chance * 7.31));
  vUp = p.z;
  gl_Position = uView * vec4(vWorld, 1.);
}`

const TREE_FS = /* glsl */ `
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in float vUp;
out vec4 outColor;
${LIGHT}
void main() { outColor = vec4(haze(lit(vColor, normalize(vNormal), vUp * 5.), vWorld), 1.); }`

/** A ribbon that keeps its width on the screen. */
const ROAD_VS = /* glsl */ `
in vec3 aHere;
in vec3 aBefore;
in vec3 aAfter;
in vec2 aSide; /* -1 or 1, and the distance along the road */
uniform mat4 uView;
uniform vec3 uScreen; /* size in pixels, and pixels per CSS pixel */
uniform float uHalf;
out float vAlong;
out float vAcross;
out vec3 vWorld;
vec4 seen(vec3 p) {
  /* A little up and towards the visitor, so the ground does not swallow it. */
  p.z += .045;
  p += normalize(uEye - p) * min(.35, uFar * .012);
  return uView * vec4(p, 1.);
}
void main() {
  vec4 a = seen(aBefore), b = seen(aHere), c = seen(aAfter);
  vec2 ahead = (c.xy / c.w - a.xy / a.w) * uScreen.xy;
  vec2 across = normalize(vec2(-ahead.y, ahead.x) + 1e-5);
  float half_ = uHalf * uScreen.z;
  b.xy += across * aSide.x * (half_ + 1.) * 2. / uScreen.xy * b.w;
  vAlong = aSide.y;
  vAcross = aSide.x * (half_ + 1.);
  vWorld = aHere;
  gl_Position = b;
}`

const ROAD_FS = /* glsl */ `
in float vAlong;
in float vAcross;
in vec3 vWorld;
uniform vec3 uScreen;
uniform float uHalf;
uniform float uTravelled;
uniform float uDash;
/* 0 the light edge, 1 the brick in it. */
uniform float uPass;
out vec4 outColor;
void main() {
  float edge = clamp(uHalf * uScreen.z - abs(vAcross) + .5, 0., 1.);
  float done = step(vAlong, uTravelled);
  float dash = step(fract(vAlong / uDash), .55);
  vec3 color;
  float alpha = edge;
  if (uPass < .5) {
    color = vec3(.97, .96, .92);
    alpha *= mix(dash * .9, 1., done);
  } else {
    color = vec3(.77, .27, .16);
    alpha *= done;
  }
  outColor = vec4(haze(color, vWorld) * alpha, alpha);
}`

const SKY_VS = /* glsl */ `
out vec2 vAt;
void main() {
  vAt = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(vAt, .9999, 1.);
}`

const SKY_FS = /* glsl */ `
in vec2 vAt;
uniform mat4 uBack;
out vec4 outColor;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.07 + 11.3; a *= .5; } return v; }
void main() {
  vec4 p = uBack * vec4(vAt, 1., 1.);
  vec3 dir = normalize(p.xyz / p.w - uEye);
  vec3 air = airColor(dir);
  float up = max(dir.z, 0.);
  vec3 color = mix(air, vec3(.30, .47, .70), smoothstep(0., .34, up));
  /* Thin clouds, drawn out by the wind. */
  float cloud = fbm(dir.xy / (up + .09) * vec2(.9, 2.2) + 4.);
  color = mix(color, vec3(.97, .93, .88), smoothstep(.54, .86, cloud) * smoothstep(.01, .12, up) * .7);
  outColor = vec4(color + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`

/** Darkness where words stand on top of the map. */
const SHADE_FS = /* glsl */ `
in vec2 vAt;
uniform vec2 uShade;
uniform vec3 uScreen;
out vec4 outColor;
void main() {
  vec2 q = vec2(vAt.x, -vAt.y) * .5 + .5;
  float words = uShade.x * smoothstep(.95, .12, length((q - vec2(.05, .2)) * vec2(1.15, 1.35)));
  float links = uShade.y * smoothstep(132., 24., q.y * uScreen.y / uScreen.z);
  float a = 1. - (1. - words) * (1. - links);
  outColor = vec4(vec3(.043, .062, .055) * a, a);
}`

/* ------------------------------------------------------------------ geometry */

/** The road as a ribbon: for every point two corners, with its neighbours and how far along it is. */
function ribbon() {
  const out: number[] = []
  let along = 0
  route.forEach((p, i) => {
    const before = route[Math.max(0, i - 1)]
    const after = route[Math.min(route.length - 1, i + 1)]
    if (i) along += Math.hypot(p[0] - before[0], p[1] - before[1])
    for (const side of [-1, 1]) out.push(...p, ...before, ...after, side, along)
  })
  return { data: new Float32Array(out), count: route.length * 2 }
}

/** Adds a face of three or four corners: each corner, then the way the face looks. */
function face(out: number[], normal: number[], corners: number[][]) {
  for (const i of corners.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) out.push(...corners[i], ...normal)
}

/** A house one long each way: walls up to the eaves, gables, and a roof that reaches a little past them. */
function house() {
  const out: number[] = []
  const E = EAVE
  face(out, [1, 0, 0], [[0.5, -0.5, 0], [0.5, 0.5, 0], [0.5, 0.5, E], [0.5, -0.5, E]])
  face(out, [-1, 0, 0], [[-0.5, 0.5, 0], [-0.5, -0.5, 0], [-0.5, -0.5, E], [-0.5, 0.5, E]])
  face(out, [0, 1, 0], [[0.5, 0.5, 0], [-0.5, 0.5, 0], [-0.5, 0.5, E], [0.5, 0.5, E]])
  face(out, [0, -1, 0], [[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, -0.5, E], [-0.5, -0.5, E]])
  face(out, [1, 0, 0], [[0.5, -0.5, E], [0.5, 0.5, E], [0.5, 0, 1]])
  face(out, [-1, 0, 0], [[-0.5, 0.5, E], [-0.5, -0.5, E], [-0.5, 0, 1]])
  const rise = 1 - E
  const low = E - 0.12 * rise
  face(out, [0, rise, 0.5], [[-0.54, 0.56, low], [0.54, 0.56, low], [0.54, 0, 1], [-0.54, 0, 1]])
  face(out, [0, -rise, 0.5], [[0.54, -0.56, low], [-0.54, -0.56, low], [-0.54, 0, 1], [0.54, 0, 1]])
  return new Float32Array(out)
}

/** A tree one high, from rings of six: the height and the radius of each, from the foot to the tip. */
function tree(rings: [number, number][]) {
  const out: number[] = []
  const at = (i: number, k: number) => [Math.cos((k / 6) * Math.PI * 2) * rings[i][1], Math.sin((k / 6) * Math.PI * 2) * rings[i][1], rings[i][0]]
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < 6; k++) {
      const [a, b, c, d] = [at(i, k), at(i, k + 1), at(i + 1, k + 1), at(i + 1, k)]
      const mid = ((k + 0.5) / 6) * Math.PI * 2
      const lean = (rings[i][1] - rings[i + 1][1]) / Math.max(0.05, rings[i + 1][0] - rings[i][0])
      const long = Math.hypot(1, lean)
      face(out, [Math.cos(mid) / long, Math.sin(mid) / long, lean / long], [a, b, c, d])
    }
  return new Float32Array(out)
}
const LEAVES = tree([[0.08, 0.02], [0.24, 0.3], [0.5, 0.38], [0.76, 0.3], [1, 0.02]])
const PINE = tree([[0.12, 0.34], [0.55, 0.12], [0.42, 0.27], [1, 0.01]])

/* ------------------------------------------------------------------ the map */

interface Drawing {
  program: WebGLProgram
  vao: WebGLVertexArrayObject
  spots: Map<string, WebGLUniformLocation | null>
  draw: () => void
}

interface Loaded {
  terrain: Drawing
  marks: Drawing
  houses: Drawing
  leaves: Drawing
  pines: Drawing
  road: Drawing
  sky: Drawing
  shade: Drawing
}

export class TravelMap {
  readonly canvas = document.createElement('canvas')
  private readonly gl: WebGL2RenderingContext | null
  private parts: Loaded | null = null
  private asked = ''

  constructor() {
    this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: true, stencil: false, powerPreference: 'high-performance' })
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.parts = null
      this.asked = ''
      this.load()
    })
  }

  get form() {
    return viewport.mobile ? '-small' : ''
  }

  /** Everything it needs, once the first screen has everything it needs. */
  load() {
    const start = async () => {
      if (!loading.done || !this.gl) return
      stop()
      const form = this.form
      if (this.asked === `map${form}`) return
      this.asked = `map${form}`
      await quiet()
      try {
        const bytes = (src: string) => fetch(src).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${src}: ${r.status}`))))
        const [heights, south, north, outer, marks, towns, trees] = await Promise.all([
          fetchPicture('/map/heights.webp'),
          fetchPicture(`/map/south${form}.webp`),
          fetchPicture(`/map/north${form}.webp`),
          fetchPicture(`/map/outer${form}.webp`),
          bytes('/map/marks.dat'),
          bytes('/map/towns.dat'),
          bytes('/map/trees.dat'),
        ])
        this.parts = this.build(heights, [south, north, outer], marks, towns, trees)
        for (const bitmap of [heights, south, north, outer]) bitmap.close()
        stir()
      } catch (error) {
        // Without the map its ground stays dark, and the words are still there.
        console.error(error)
        this.asked = ''
      }
    }
    const stop = loading.subscribe(() => void start())
    void start()
    return stop
  }

  private program(vertex: string, fragment: string) {
    const gl = this.gl!
    const program = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, COMMON + vertex],
      [gl.FRAGMENT_SHADER, COMMON + fragment],
    ] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) console.error(gl.getProgramInfoLog(program))
    return program
  }

  private drawing(vertex: string, fragment: string, setup: (program: WebGLProgram) => () => void): Drawing {
    const gl = this.gl!
    const program = this.program(vertex, fragment)
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const draw = setup(program)
    gl.bindVertexArray(null)
    return { program, vao, spots: new Map(), draw }
  }

  private buffer(data: AllowSharedBufferSource, target: number = 0x8892 /* ARRAY_BUFFER */) {
    const gl = this.gl!
    const buffer = gl.createBuffer()
    gl.bindBuffer(target, buffer)
    gl.bufferData(target, data, gl.STATIC_DRAW)
    return buffer
  }

  private attribute(program: WebGLProgram, name: string, size: number, type: number, stride: number, offset: number, normalized = false, divisor = 0) {
    const gl = this.gl!
    const at = gl.getAttribLocation(program, name)
    if (at < 0) return
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, size, type, normalized, stride, offset)
    gl.vertexAttribDivisor(at, divisor)
  }

  private texture(unit: number, bitmap: ImageBitmap, heights = false) {
    const gl = this.gl!
    gl.activeTexture(gl.TEXTURE0 + unit)
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, heights ? gl.RGB8 : gl.RGBA8, heights ? gl.RGB : gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    if (heights) {
      for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST)
      return
    }
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    // Seen at a slant, the ground stays sharp into the distance.
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number))
  }

  private build(heights: ImageBitmap, [south, north, outer]: ImageBitmap[], marks: ArrayBuffer, towns: ArrayBuffer, trees: ArrayBuffer): Loaded {
    const gl = this.gl!
    this.texture(0, heights, true)
    this.texture(1, south)
    this.texture(2, north)
    this.texture(3, outer)

    const at = new Float32Array(xs.length * ys.length * 2)
    ys.forEach((y, j) => xs.forEach((x, i) => at.set([x, y], (j * xs.length + i) * 2)))
    // A phone gets every other row and column.
    const skip = viewport.mobile ? 2 : 1
    const lines = (n: number) => {
      const list: number[] = []
      for (let i = 0; i < n - 1; i += skip) list.push(i)
      list.push(n - 1)
      return list
    }
    const [across, along] = [lines(xs.length), lines(ys.length)]
    const corners = new Uint32Array((across.length - 1) * (along.length - 1) * 6)
    let k = 0
    for (let j = 0; j < along.length - 1; j++)
      for (let i = 0; i < across.length - 1; i++) {
        const a = along[j] * xs.length + across[i]
        const b = along[j] * xs.length + across[i + 1]
        const c = along[j + 1] * xs.length + across[i + 1]
        const d = along[j + 1] * xs.length + across[i]
        corners.set([a, b, c, a, c, d], k)
        k += 6
      }
    const terrain = this.drawing(TERRAIN_VS, TERRAIN_FS, (program) => {
      this.buffer(at)
      this.attribute(program, 'aAt', 2, gl.FLOAT, 8, 0)
      this.buffer(corners, gl.ELEMENT_ARRAY_BUFFER)
      return () => gl.drawElements(gl.TRIANGLES, corners.length, gl.UNSIGNED_INT, 0)
    })

    const [points, count] = new Uint32Array(marks, 0, 2)
    const mark = this.drawing(MARK_VS, MARK_FS, (program) => {
      this.buffer(new Uint8Array(marks, 8, points * 16))
      this.attribute(program, 'aPosition', 3, gl.SHORT, 16, 0)
      this.attribute(program, 'aNormal', 3, gl.BYTE, 16, 8, true)
      this.attribute(program, 'aColor', 3, gl.UNSIGNED_BYTE, 16, 12, true)
      this.buffer(new Uint32Array(marks, 8 + points * 16, count), gl.ELEMENT_ARRAY_BUFFER)
      return () => gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0)
    })

    const shell = house()
    const houses = this.drawing(HOUSE_VS, HOUSE_FS, (program) => {
      this.buffer(shell)
      this.attribute(program, 'aCorner', 3, gl.FLOAT, 24, 0)
      this.attribute(program, 'aSide', 3, gl.FLOAT, 24, 12)
      this.buffer(towns)
      this.attribute(program, 'aPlace', 4, gl.FLOAT, 32, 0, false, 1)
      this.attribute(program, 'aShape', 4, gl.FLOAT, 32, 16, false, 1)
      return () => gl.drawArraysInstanced(gl.TRIANGLES, 0, shell.length / 6, towns.byteLength / 32)
    })

    // Pines high up, leaves lower down. The list is shuffled, so a phone takes every other one.
    const all = new Float32Array(trees)
    const [leafy, piny]: number[][] = [[], []]
    for (let i = 0; i < all.length; i += viewport.mobile ? 8 : 4) (all[i + 2] > 2.5 ? piny : leafy).push(all[i], all[i + 1], all[i + 2], all[i + 3])
    const wood = (shape: Float32Array, places: number[], color: [number, number, number]) =>
      this.drawing(TREE_VS, TREE_FS, (program) => {
        this.buffer(shape)
        this.attribute(program, 'aCorner', 3, gl.FLOAT, 24, 0)
        this.attribute(program, 'aSide', 3, gl.FLOAT, 24, 12)
        this.buffer(new Float32Array(places))
        this.attribute(program, 'aPlace', 4, gl.FLOAT, 16, 0, false, 1)
        gl.useProgram(program)
        gl.uniform3f(gl.getUniformLocation(program, 'uLeaf'), ...color)
        return () => gl.drawArraysInstanced(gl.TRIANGLES, 0, shape.length / 6, places.length / 4)
      })
    const leaves = wood(LEAVES, leafy, [0.21, 0.3, 0.15])
    const pines = wood(PINE, piny, [0.14, 0.23, 0.16])

    const line = ribbon()
    const road = this.drawing(ROAD_VS, ROAD_FS, (program) => {
      this.buffer(line.data)
      this.attribute(program, 'aHere', 3, gl.FLOAT, 44, 0)
      this.attribute(program, 'aBefore', 3, gl.FLOAT, 44, 12)
      this.attribute(program, 'aAfter', 3, gl.FLOAT, 44, 24)
      this.attribute(program, 'aSide', 2, gl.FLOAT, 44, 36)
      return () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, line.count)
    })

    const sky = this.drawing(SKY_VS, SKY_FS, () => () => gl.drawArrays(gl.TRIANGLES, 0, 3))
    const shade = this.drawing(SKY_VS, SHADE_FS, () => () => gl.drawArrays(gl.TRIANGLES, 0, 3))
    return { terrain, marks: mark, houses, leaves, pines, road, sky, shade }
  }

  private use(d: Drawing) {
    const gl = this.gl!
    gl.useProgram(d.program)
    gl.bindVertexArray(d.vao)
    return (name: string) => {
      if (!d.spots.has(name)) d.spots.set(name, gl.getUniformLocation(d.program, name))
      return d.spots.get(name)!
    }
  }

  /** Nothing is drawn until everything has come. */
  draw(shot: Shot) {
    const { gl, parts, canvas } = this
    if (!gl || !parts || gl.isContextLost()) return
    const ratio = Math.min(window.devicePixelRatio || 1, viewport.mobile ? 1.5 : 2)
    const [width, height] = [Math.round(viewport.w * ratio), Math.round(viewport.h * ratio)]
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl.viewport(0, 0, width, height)
    gl.clearColor(0.13, 0.2, 0.24, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    const common = (spot: (name: string) => WebGLUniformLocation) => {
      gl.uniform3f(spot('uEye'), ...shot.eye)
      gl.uniform1f(spot('uFar'), shot.far)
    }

    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    let spot = this.use(parts.sky)
    common(spot)
    gl.uniformMatrix4fv(spot('uBack'), false, shot.back)
    parts.sky.draw()

    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    spot = this.use(parts.terrain)
    common(spot)
    gl.uniformMatrix4fv(spot('uView'), false, shot.matrix)
    gl.uniform1i(spot('uHeights'), 0)
    gl.uniform1i(spot('uSouth'), 1)
    gl.uniform1i(spot('uNorth'), 2)
    gl.uniform1i(spot('uOuter'), 3)
    gl.uniform4fv(spot('uBoxSouth'), sheets.south)
    gl.uniform4fv(spot('uBoxNorth'), sheets.north)
    gl.uniform4fv(spot('uBoxOuter'), sheets.outer)
    gl.uniform1f(spot('uExag'), exag)
    gl.uniform1i(spot('uWide'), xs.length)
    parts.terrain.draw()

    for (const d of [parts.houses, parts.leaves, parts.pines, parts.marks]) {
      spot = this.use(d)
      common(spot)
      gl.uniformMatrix4fv(spot('uView'), false, shot.matrix)
      d.draw()
    }

    gl.depthMask(false)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    spot = this.use(parts.road)
    common(spot)
    gl.uniformMatrix4fv(spot('uView'), false, shot.matrix)
    gl.uniform3f(spot('uScreen'), width, height, ratio)
    gl.uniform1f(spot('uTravelled'), shot.travelled)
    gl.uniform1f(spot('uDash'), Math.max(0.35, shot.far * 0.028))
    const wide = viewport.mobile ? 2.6 : 3.4
    for (const [pass, half] of [[0, wide], [1, wide * 0.55]]) {
      gl.uniform1f(spot('uPass'), pass)
      gl.uniform1f(spot('uHalf'), half)
      parts.road.draw()
    }

    gl.disable(gl.DEPTH_TEST)
    spot = this.use(parts.shade)
    gl.uniform2f(spot('uShade'), shot.shade.words, shot.shade.links)
    gl.uniform3f(spot('uScreen'), width, height, ratio)
    parts.shade.draw()
    gl.depthMask(true)
    gl.bindVertexArray(null)
  }
}
