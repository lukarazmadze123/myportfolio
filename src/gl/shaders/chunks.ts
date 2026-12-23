export const NOISE = /* glsl */ `
float hash(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}
float hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.7; a *= .5; }
  return v;
}
`

/**
 * When a spot on the head takes part in a change, 0..1. Worked out once (see spots.ts) and shared
 * by stone, letters and lines, so all three always agree on where the edge between two states is.
 */
export const FRONTS = /* glsl */ `
const float PI = 3.14159265;
/* The dot circles the head from behind his right ear across the face; the stone follows it. */
float frontBreak(vec3 p) {
  float turn = (atan(p.x, p.z) + PI) / (2. * PI);
  float height = clamp((p.y + 1.28) / 2., 0., 1.);
  return clamp(turn * .62 + (1. - height) * .22 + noise(p * 5.5) * .16, 0., 1.);
}
/* Marble rises from the shoulders to the hair. */
float frontFill(vec3 p) {
  float height = clamp((p.y + 1.28) / 2., 0., 1.);
  return clamp(height * .9 + noise(p * 2.6 + 9.) * .075 + noise(p * 11.) * .025, 0., 1.);
}
`

/** The scan ends in a torn edge below the neck. He comes out of the dark instead. */
export const DARK = /* glsl */ `
float outOfDark(vec3 p) { return smoothstep(-.735, -.47, p.y); }
`

/** One hard lamp: the same function lights stone and letters. */
export const LIGHT = /* glsl */ `
uniform vec3 uKey;
uniform float uPower;
uniform float uFillLight;
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowMatrix;
uniform float uShadowTexel;
uniform vec3 uAim;
uniform vec2 uCone;

vec3 shadowCoord(vec3 world, vec3 n) {
  vec4 c = uShadowMatrix * vec4(world + n * .011, 1.);
  return c.xyz / c.w * .5 + .5;
}
/* A theatre spot: bright where it points, gone a hand's width further. */
float falloff(vec3 world) {
  vec3 ray = world - uKey;
  float d = length(ray);
  float cone = smoothstep(uCone.y, uCone.x, dot(ray / d, normalize(uAim - uKey)));
  return cone * 5.2 / (1.4 + d * d);
}
`
