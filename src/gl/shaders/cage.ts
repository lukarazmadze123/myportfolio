import { DARK, FRONTS, LIGHT, NOISE } from './chunks'

/** Each instance is one edge of the blueprint, drawn like a pen stroke from A to B. */
export const cageVertex = /* glsl */ `
in vec3 aA;
in vec3 aB;
in vec3 aNa;
in vec3 aNb;
${NOISE}
${FRONTS}
${LIGHT}
${DARK}
uniform vec2 uView;
uniform vec3 uEye;
uniform vec3 uPen;
uniform float uGrow;
uniform float uFill;
uniform float uOut;
uniform float uWidth;
out float vAcross;
out float vAlpha;

void main() {
  vec3 mid = (aA + aB) * .5;
  float delay = clamp(distance(mid, uPen) / 2.1 + (hash(mid * 91.) - .5) * .12, 0., 1.);
  float g = clamp((uGrow * 1.35 - delay) / .35, 0., 1.);
  g = g * g * (3. - 2. * g);

  vec4 a = projectionMatrix * modelViewMatrix * vec4(aA, 1.);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(mix(aA, aB, g), 1.);
  vec2 pa = a.xy / a.w * uView * .5;
  vec2 pb = b.xy / b.w * uView * .5;
  vec2 dir = pb - pa;
  float len = max(length(dir), 1e-4);
  dir /= len;
  vec2 side = vec2(-dir.y, dir.x);
  float half_ = uWidth * .5 + .75;
  vec4 end = position.x < .5 ? a : b;
  vec2 px = (position.x < .5 ? pa : pb) + side * position.y * half_;

  vec3 n = normalize(mat3(modelMatrix) * mix(aNa, aNb, position.x));
  vec3 world = (modelMatrix * vec4(mix(aA, aB, position.x), 1.)).xyz;
  float facing = smoothstep(-.02, .30, dot(n, normalize(uEye - world)));
  float lit = .5 + .5 * dot(n, normalize(uKey - world));

  /* Lines retire as the stone climbs past them. */
  float covered = smoothstep(-.02, .05, uFill * 1.06 - .03 - frontFill(mid));
  vAlpha = step(.001, g) * facing * (.16 + .56 * lit * lit) * (1. - covered) * (1. - uOut) * outOfDark(mid);
  vAcross = position.y * half_;
  gl_Position = vec4(px / (uView * .5), end.z / end.w - .0009, 1.);
}
`

export const cageFragment = /* glsl */ `
precision highp float;
uniform vec3 uInk;
uniform float uWidth;
in float vAcross;
in float vAlpha;
out vec4 outColor;
void main() {
  float a = (1. - smoothstep(uWidth * .5 - .5, uWidth * .5 + .5, abs(vAcross))) * vAlpha;
  if (a < .004) discard;
  outColor = vec4(uInk * a, a);
}
`
