import { LIGHT } from './chunks'

/**
 * One instance is one thing: a rendered picture of it that always faces the visitor.
 * It is drawn twice in a row, first as the soft shadow it throws on whatever lies under it, then as itself.
 */
const places = (count: number) => /* glsl */ `
in vec4 aPlace; /* where it is, and the length of its longer side */
in vec4 aTurn;  /* cosine and sine of its angle, which picture (negative: mirrored), how much of it is there */
in vec4 aFace;  /* which way the stone under it faces, and how much of the sky it sees */
in vec2 aMood;  /* 0 on his head, 1 on the wall; how much it leans out of the picture */
uniform vec4 uCells[${count}];
uniform float uRoom;

vec2 corner(vec2 at, vec4 cell, float spread) {
  vec2 side = cell.zw / max(cell.z, cell.w) * aPlace.w;
  vec2 grown = side * (1. + 2. * spread * uRoom / cell.zw);
  vec2 q = at * grown * vec2(sign(aTurn.z), 1.);
  return mat2(aTurn.x, aTurn.y, -aTurn.y, aTurn.x) * q;
}
vec2 picture(vec2 at, vec4 cell, float spread) {
  vec2 grown = cell.zw + 2. * spread * uRoom;
  return cell.xy + cell.zw * .5 + vec2(at.x, -at.y) * grown;
}
`

export const thingsVertex = (count: number) => /* glsl */ `
${LIGHT}
${places(count)}
out vec2 vUv;
out vec3 vWorld;
flat out vec4 vFace;
flat out vec3 vMood;

void main() {
  vec4 cell = uCells[int(abs(aTurn.z) - .5)];
  /* The first four corners belong to the shadow. */
  float shadow = 1. - position.z;
  vUv = picture(position.xy, cell, shadow);
  vec2 q = corner(position.xy, cell, shadow);
  /* On the wall the light throws its shadow. On his head and in the air it falls on the things below. */
  vec3 L = normalize(uKey - aPlace.xyz);
  q += shadow * vec2(-L.x, -L.y) * .034 * (.6 + aPlace.w);
  float there = aTurn.w * mix(1., .62 * (1. - smoothstep(.0, .5, aMood.x)), shadow);
  vWorld = aPlace.xyz + vec3(q, 0.);
  vFace = aFace;
  vMood = vec3(aMood.x, there, shadow);
  vec4 clip = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  clip.z -= (.0012 + .0006 * position.z) * clip.w;
  gl_Position = clip;
}
`

export const thingsFragment = /* glsl */ `
precision highp float;
${LIGHT}
uniform sampler2D uAtlas;
in vec2 vUv;
in vec3 vWorld;
flat in vec4 vFace;
flat in vec3 vMood;
out vec4 outColor;
void main() {
  if (vMood.z > .5) {
    /* A blurred copy of the thing is a good shadow, and the small copies of the picture are blurred already. */
    float a = textureLod(uAtlas, vUv, 3.6).a * vMood.y;
    outColor = vec4(vec3(.022, .026, .022) * a, a);
    return;
  }
  vec4 t = texture(uAtlas, vUv, -.6);
  if (t.a < .004) discard;

  vec3 L = normalize(uKey - vWorld);
  float facing = max(dot(vFace.xyz, L), 0.);
  vec3 c = shadowCoord(vWorld, vFace.xyz * 3.);
  float open = c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. ? 1. : textureLod(uShadow, vec3(c.xy, c.z - uBias * 6.), 0.);
  float free = mix(facing * mix(.22, 1., open) * 1.12, .92, smoothstep(.0, .6, vMood.x));
  vec3 light = vec3(1., .965, .90) * sunOn(vWorld) * free + vec3(1., .9, .76) * lampOn(vWorld) * mix(facing, 1., vMood.x);
  light = light * 1.12 + mix(vec3(.22, .21, .19), vec3(.27, .30, .31), vFace.y * .5 + .5) * uSky * mix(vFace.w, 1., vMood.x);

  vec3 color = pow(t.rgb / t.a, vec3(2.2)) * light;
  /* Rolls off like film, so a white dumpling in the sun keeps its folds. */
  color = color * (1. + color * .18) / (1. + color * .42);
  outColor = vec4(pow(color, vec3(1. / 2.2)), 1.) * t.a * vMood.y;
}
`

/** The same things as the light sees them, thrown on the wall. */
export const thingsCastVertex = (count: number) => /* glsl */ `
${LIGHT}
${places(count)}
out vec2 vUv;
out float vThere;
void main() {
  vec4 cell = uCells[int(abs(aTurn.z) - .5)];
  vUv = picture(position.xy, cell, 0.);
  vThere = position.z > .5 ? aTurn.w : 0.;
  vec3 p = aPlace.xyz + vec3(corner(position.xy, cell, 0.), 0.);
  gl_Position = projectionMatrix * viewMatrix * vec4(onWall(p), WALL, 1.);
}
`
export const thingsCastFragment = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
in vec2 vUv;
in float vThere;
out vec4 outColor;
void main() { outColor = vec4(texture(uAtlas, vUv).a * vThere); }
`
