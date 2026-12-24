import { LIGHT, NOISE } from './chunks'

/** Covers the screen. */
export const wallVertex = /* glsl */ `
uniform vec4 uFrame;
out vec2 vWall;
out vec2 vScreen;
void main() {
  vScreen = position.xy * .5 + .5;
  vWall = uFrame.xy + position.xy * uFrame.zw;
  gl_Position = vec4(position.xy, 0., 1.);
}
`

/**
 * The plaster is a picture that belongs to the page, in full sun, with the headline painted on it.
 * This lies over both and takes the light away where it does not reach.
 */
export const wallFragment = /* glsl */ `
precision highp float;
${NOISE}
${LIGHT}
uniform sampler2D uCast;
uniform vec3 uShade;
in vec2 vWall;
in vec2 vScreen;
out vec4 outColor;
void main() {
  float open = 1. - texture(uCast, vScreen).r;
  vec3 here = vec3(vWall, WALL);
  vec3 ray = uKey - here;
  /* Under the lintel it is a little darker than further down, where the street throws light back. */
  float sky = uSky * mix(.27, .21, smoothstep(-.8, .9, vWall.y));
  float sun = sunOn(here);
  float light = sky + (sun + lampOn(here) * ray.z / length(ray) * 1.5) * open;
  /* Counted from what the picture shows: plaster in the sun. */
  float a = 1. - pow(clamp(light / 1.24, 0., 1.), 1. / 2.2);
  a = clamp(a + (hash2(gl_FragCoord.xy) - .5) / 255. * 1.5, 0., 1.);
  /* A low sun paints the green wall with its own colour. */
  outColor = vec4(uShade * a + vec3(.17, .045, -.045) * (uDusk * sun * open), a);
}
`

/** His shadow, thrown on the wall by whatever lights him. Seen by the camera, so it is as sharp as the picture needs. */
export const castVertex = /* glsl */ `
in vec2 aFront;
out vec2 vFront;
${LIGHT}
void main() {
  vFront = aFront;
  vec4 world = modelMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * viewMatrix * vec4(onWall(world.xyz), WALL, 1.);
}
`
export const castFragment = /* glsl */ `
precision highp float;
uniform float uBreak;
uniform float uFill;
uniform float uGone;
in vec2 vFront;
out vec4 outColor;
void main() {
  if (vFront.x < min(uBreak, uGone) * 1.04 - .02 && vFront.y >= uFill * 1.06 - .03) discard;
  outColor = vec4(1.);
}
`

/** The sun is wider than a point, so a shadow that has travelled this far has lost its edge. */
export const softenVertex = /* glsl */ `
out vec2 vAt;
void main() { vAt = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }
`
export const softenFragment = /* glsl */ `
precision highp float;
uniform sampler2D uFrom;
uniform vec2 uStep;
in vec2 vAt;
out vec4 outColor;
void main() {
  float sum = texture(uFrom, vAt).r * .227027;
  sum += (texture(uFrom, vAt + uStep * 1.384615).r + texture(uFrom, vAt - uStep * 1.384615).r) * .316216;
  sum += (texture(uFrom, vAt + uStep * 3.230769).r + texture(uFrom, vAt - uStep * 3.230769).r) * .070270;
  outColor = vec4(sum);
}
`
