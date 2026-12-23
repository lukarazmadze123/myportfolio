import { DARK, LIGHT, NOISE } from './chunks'

/**
 * One instance is one letter of the prompt. It lives in two places at once: a point on
 * David's face and a slot in the typeset page. `l` says how far it is between them.
 */
export const lettersVertex = /* glsl */ `
in vec3 aPoint;
in vec3 aNormal;
in float aAo;
in vec2 aSlot;
in float aRow;
in vec4 aUv;
in vec4 aBox;
in vec4 aSeed;
in float aNode;
in float aFront;
const float PI = 3.14159265;
${NOISE}
${LIGHT}
${DARK}
uniform vec2 uView;
uniform vec3 uEye;
uniform float uLeave;
uniform float uSettle;
uniform float uShrink;
uniform float uAlpha;
uniform float uPageSize;
uniform float uPageWidth;
uniform float uFaceSize;
uniform float uDrift;
uniform float uTime;
uniform vec4 uQuiet;
uniform sampler2D uPortrait;
uniform sampler2D uLampDepth;
out vec2 vUv;
out vec2 vCorner;
out float vBright;
out float vRound;

float wave(float progress, float front, float spread) {
  float t = clamp((progress * (1. + spread) - front) / spread, 0., 1.);
  return t * t * (3. - 2. * t);
}

void main() {
  float front = aFront;
  float left = wave(uLeave, front, .46);
  float home = wave(uSettle, clamp(1. - front * .75 - aSeed.x * .25, 0., 1.), .5);
  float l = left * (1. - home);
  float dir = uSettle > 0. ? -1. : 1.;
  float air = sin(PI * l);

  /* Off the face: the letters wind around him, always the same way round. */
  float turn = dir * l * (1.5 + 2.1 * aSeed.x);
  float c = cos(turn), s = sin(turn);
  vec3 p = aPoint + aNormal * l * .12;
  p.xz = mat2(c, -s, s, c) * p.xz * (1. + l * (.45 + 1.15 * aSeed.y));
  p.y += l * (aSeed.z - .5) * 1.3 + air * .16 * sin(turn * 2. + aSeed.w * 6.28);
  p += (vec3(noise(p * 2.2 + uTime * .11), noise(p * 2.2 + 31. - uTime * .09), 0.) - vec3(.5, .5, 0.)) * air * .5;

  vec4 world = modelMatrix * vec4(p, 1.);
  vec4 clip = projectionMatrix * viewMatrix * world;
  vec2 at = clip.xy / clip.w;

  /* On the page: every line slides a little, neighbours in opposite directions. */
  float way = mod(aRow, 2.) < .5 ? 1. : -1.;
  float x = mod(aSlot.x + way * uDrift * (.6 + .4 * fract(aRow * .37)), uPageWidth);
  vec2 page = vec2((x - (uPageWidth - uView.x) * .5) / uView.x, aSlot.y / uView.y);
  vec2 pageAt = vec2(page.x * 2. - 1., 1. - page.y * 2.);

  float k = smoothstep(.34, 1., l);
  vec2 pos = mix(at, pageAt, k);

  /* Light on the face. */
  vec4 rest = modelMatrix * vec4(aPoint, 1.);
  vec3 N = normalize(mat3(modelMatrix) * aNormal);
  vec3 V = normalize(uEye - rest.xyz);
  vec3 L = normalize(uKey - rest.xyz);
  vec3 sc = shadowCoord(rest.xyz, N);
  float seen = dot(textureLod(uLampDepth, sc.xy, 0.), vec4(1., 1. / 255., 1. / 65025., 1. / 16581375.));
  float sh = step(sc.z - .004, seen);
  float lit = max(dot(N, L), 0.) * sh * falloff(rest.xyz) * uPower;
  float facing = smoothstep(.02, .38, dot(N, V));
  float onFace = (.13 + 1.3 * pow(clamp(lit, 0., 1.4), .66)) * facing * (.35 + .65 * aAo) * outOfDark(aPoint);

  /* On the page the portrait survives as tone: letters over his face stay bright. */
  float tone = textureLod(uPortrait, pageAt * .5 + .5, 0.).r;
  float onPage = .085 + 1.05 * smoothstep(.03, .62, tone);
  onPage *= step(0., aSlot.x);

  float bright = mix(onFace, onPage, k);
  bright = mix(bright, .62 * (.4 + .6 * aSeed.w), air * (1. - k) * .8);
  /* The copy beside him has to stay readable, whatever flies past. */
  vec2 q = abs((vec2(pos.x, -pos.y) * .5 + .5 - uQuiet.xy) / uQuiet.zw);
  bright *= mix(.16, 1., smoothstep(.7, 1.3, max(q.x, q.y)));

  float size = mix(uFaceSize * (.82 + .36 * aSeed.y), uPageSize, k) * (1. + air * .25);
  /* Drawing nodes: a few letters collapse into points, the rest vanish. */
  float node = aNode * uShrink;
  size *= mix(1., mix(0., .30, aNode), uShrink);
  bright = mix(bright, .95 * facing * outOfDark(aPoint), node);

  float spin = air * (aSeed.z - .5) * 5.;
  vec2 corner = aBox.xy + position.xy * aBox.zw;
  corner = mix(corner - vec2(.25, .33) * (1. - k), position.xy - .5, uShrink);
  corner = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * corner;
  pos += corner * size * 2. / uView;

  vUv = aUv.xy + position.xy * aUv.zw;
  vCorner = position.xy * 2. - 1.;
  vRound = uShrink;
  /* A letter is only there once the stone at its spot has gone. */
  float present = smoothstep(front - .01, front + .015, uLeave * 1.04 - .01 + step(.999, uLeave));
  vBright = bright * uAlpha * max(present, step(.0001, uSettle));
  float z = mix(clip.z / clip.w - .0008, -.9, k);
  gl_Position = vec4(pos, z, 1.);
}
`

export const lettersFragment = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform vec3 uInk;
in vec2 vUv;
in vec2 vCorner;
in float vBright;
in float vRound;
out vec4 outColor;
void main() {
  float letter = texture(uAtlas, vUv).a;
  float d = length(vCorner);
  float point = 1. - smoothstep(1. - fwidth(d) * 1.5, 1., d);
  float a = mix(letter, point, smoothstep(.35, .8, vRound)) * clamp(vBright, 0., 1.);
  if (a < .004) discard;
  outColor = vec4(uInk * a, a);
}
`
