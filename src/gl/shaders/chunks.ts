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
 * by stone, things and lines, so all three always agree on where the edge between two states is.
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

/** The cast is broken below the neck, so he is cut off clean above that. On a wide screen its edge does this before. */
export const ENDS = /* glsl */ `
float still(vec3 p) { return smoothstep(-.742, -.722, p.y); }
`

/** Where the wall stands, counted from the middle of his head. */
export const WALL = -1.1
/** How steeply the shadows of level boards fall, because the sun comes in from the side. */
export const SLANT = 0.2

/**
 * One light at a time: the sun, which comes through a studio window, or the dot as a lamp.
 * The same functions light the stone, the wall and everything in the air between them.
 */
export const LIGHT = /* glsl */ `
/* Where the light stands, in head units. The sun is simply very far away. */
uniform vec3 uKey;
uniform float uSun;
/* 1 when the sun is low and red. */
uniform float uDusk;
uniform float uLamp;
/* What is left where neither of them reaches. */
uniform float uSky;
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowMatrix;
uniform float uShadowTexel;
uniform float uBias;
uniform sampler2D uWindow;
/* Corner and size of one storey of the window, as its shadow lies on the wall. */
uniform vec4 uPane;
const float WALL = ${WALL.toFixed(2)};

vec3 shadowCoord(vec3 world, vec3 n) {
  vec4 c = uShadowMatrix * vec4(world + n * .011, 1.);
  return c.xyz / c.w * .5 + .5;
}
/* Follows the light through a point until it meets the wall. */
vec2 onWall(vec3 p) { return uKey.xy + (p.xy - uKey.xy) * (WALL - uKey.z) / (p.z - uKey.z); }
/* What the window lets through. */
float through(vec2 wall) {
  vec2 at = wall - uPane.xy;
  return texture(uWindow, vec2(at.x, at.y + at.x * ${SLANT.toFixed(2)}) / uPane.zw).r;
}
float sunOn(vec3 p) { return uSun > .001 ? uSun * through(onWall(p)) : 0.; }
float lampOn(vec3 p) { vec3 ray = p - uKey; return uLamp * 5.2 / (1.4 + dot(ray, ray)); }
`
