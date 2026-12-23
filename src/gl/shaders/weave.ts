import { LIGHT } from './chunks'

export const weaveVertex = /* glsl */ `
${LIGHT}
out vec2 vUv;
out vec3 vShadow;
void main() {
  vUv = uv;
  vShadow = shadowCoord(position, vec3(0.));
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}
`

export const weaveFragment = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform sampler2D uLampDepth;
uniform vec3 uInk;
uniform float uAlpha;
in vec2 vUv;
in vec3 vShadow;
out vec4 outColor;

/* Distance from the lamp, from the packed copy of its depth. */
float away(float depth) { return 2. * .6 * 9. / (9.6 - (depth * 2. - 1.) * 8.4); }

void main() {
  float a = texture(uAtlas, vUv, -.7).a * uAlpha;
  if (a < .004) discard;
  /* A curl in front of a letter darkens it, but only close by: the word has to stay readable. */
  float mine = away(vShadow.z);
  float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float dark = 0.;
  for (int i = 0; i < 10; i++) {
    float r = sqrt((float(i) + .5) / 10.) * .009;
    float t = float(i) * 2.39996 + spin;
    vec4 packed_ = textureLod(uLampDepth, vShadow.xy + vec2(cos(t), sin(t)) * r, 0.);
    float gap = mine - away(dot(packed_, vec4(1., 1. / 255., 1. / 65025., 1. / 16581375.)));
    dark += smoothstep(.012, .03, gap) * exp(-gap * 7.);
  }
  outColor = vec4(uInk * (1. - .8 * dark / 10.) * a, a);
}
`

export const weaveCaster = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform float uCast;
in vec2 vUv;
out vec4 outColor;
void main() {
  /* Thinning out in a fine pattern, the shadow filter turns that into a fading shadow. */
  float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))));
  if (texture(uAtlas, vUv).a < .5 || grain >= uCast) discard;
  vec4 p = fract(gl_FragCoord.z * vec4(1., 255., 65025., 16581375.));
  outColor = p - p.yzww * vec4(1. / 255., 1. / 255., 1. / 255., 0.);
}
`
