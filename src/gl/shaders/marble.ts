import { LIGHT, NOISE } from './chunks'

export const marbleVertex = /* glsl */ `
invariant gl_Position;
in vec3 aSmooth;
in vec4 aBake;
in vec4 aTangent;
in vec2 aFront;
uniform float uBreak;
uniform float uFill;
${LIGHT}
out vec3 vWorld;
out vec3 vNormal;
out vec3 vSmooth;
out vec3 vShadow;
out vec3 vObject;
out float vBake;
out vec2 vFront;
out vec2 vUv;
out vec4 vTangent;

void main() {
  /* Where the stone has broken off, a dark core is left a little further in, for the things to sit on. */
  float taken = smoothstep(0., .05, uBreak * 1.04 - .02 - aFront.x) * step(uFill, .0001);
  vec4 world = modelMatrix * vec4(position - normal * .045 * taken, 1.);
  mat3 turn = mat3(modelMatrix);
  vWorld = world.xyz;
  vNormal = normalize(turn * normal);
  vSmooth = normalize(turn * aSmooth);
  vShadow = shadowCoord(world.xyz, vNormal);
  vObject = position;
  vBake = aBake.r;
  vFront = aFront;
  vUv = uv;
  vTangent = vec4(turn * aTangent.xyz, aTangent.w);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

export const marbleFragment = /* glsl */ `
precision highp float;
${NOISE}
${LIGHT}
/* The pictures of the stone, see scripts/build-model.mjs. */
uniform sampler2D uColor;
uniform sampler2D uSurface;
uniform sampler2D uDetail;
uniform vec3 uEye;
uniform vec3 uRimColor;
uniform float uRim;
uniform float uBreak;
uniform float uFill;
uniform float uGone;
uniform float uExposure;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vSmooth;
in vec3 vShadow;
in vec3 vObject;
in float vBake;
in vec2 vFront;
in vec2 vUv;
in vec4 vTangent;
out vec4 outColor;

/* Written out instead of a loop, because Direct3D warns about comparing depths in one. */
#define TAP(i) { float r = sqrt((float(i) + .5) / 8.) * 2.6, a = float(i) * 2.39996 + spin; sum += textureLod(uShadow, vec3(c.xy + vec2(cos(a), sin(a)) * r * uShadowTexel, c.z - uBias), 0.); }

float shade(vec3 c) {
  if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. || c.z > 1.) return 1.;
  float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float sum = 0.;
  TAP(0) TAP(1) TAP(2) TAP(3) TAP(4) TAP(5) TAP(6) TAP(7)
  return sum / 8.;
}

vec3 film(vec3 x) {
  return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
}

void main() {
  /* Stone is there if nothing has taken it yet, or if it has already grown back. */
  float grain = (hash2(floor(gl_FragCoord.xy * .75)) - .5) * .035;
  bool standing = vFront.x + grain >= uBreak * 1.04 - .02;
  bool grown = vFront.y + grain < uFill * 1.06 - .03;
  bool core = !standing && !grown;
  if (core && (uFill > .0001 || vFront.x + grain < uGone * 1.04 - .02)) discard;

  /* The relief of the chisel work leans the surface this way and that. */
  vec3 Ng = normalize(vNormal);
  vec3 T = normalize(vTangent.xyz - Ng * dot(Ng, vTangent.xyz));
  vec3 B = cross(Ng, T) * vTangent.w;
  vec2 lean = texture(uDetail, vUv).rg * 2. - 1.;
  vec3 N = normalize(T * lean.x + B * lean.y + Ng * sqrt(max(1. - dot(lean, lean), 0.)));
  if (!gl_FrontFacing) N = -N;
  vec3 S = normalize(vSmooth);
  vec3 V = normalize(uEye - vWorld);
  vec3 L = normalize(uKey - vWorld);
  vec3 H = normalize(L + V);
  /* r: how rough, g: how much of the room it sees close by, b: how far the light gets under its skin. */
  vec3 skin = texture(uSurface, vUv).rgb;
  float ao = vBake * vBake * mix(.55, 1., skin.g);
  /* Dust has settled in the chisel marks: where the relief leans towards itself from both sides. */
  vec2 step_ = max(1.5 / vec2(textureSize(uDetail, 0)), fwidth(vUv));
  float across = texture(uDetail, vUv + vec2(step_.x, 0.)).r - texture(uDetail, vUv - vec2(step_.x, 0.)).r;
  float down = texture(uDetail, vUv - vec2(0., step_.y)).g - texture(uDetail, vUv + vec2(0., step_.y)).g;
  float cavity = clamp(-(across + down) * 2.2, 0., 1.);

  /* Old white marble. Its picture was taken darker and yellower than he stands in this light. */
  vec3 stone = texture(uColor, vUv).rgb;
  stone = mix(vec3(dot(stone, vec3(.2126, .7152, .0722))), stone, .72);
  stone = 1. - pow(1. - stone, vec3(3.1));
  stone *= mix(vec3(1.), vec3(.50, .43, .35), smoothstep(.10, .70, cavity));

  float nl = dot(N, L);
  float sl = dot(S, L);

  /* Light walks a little way through marble, red furthest: soft terminator, crisp chisel work. */
  vec3 wrap = vec3(.17, .145, .12) * (.6 + 1.1 * skin.b);
  vec3 soft = max((vec3(sl) + wrap) / (1. + wrap), 0.);
  vec3 diffuse = mix(vec3(max(nl, 0.)), soft, vec3(.36, .33, .30));
  /* The side that is turned away needs no question to the shadow map. */
  float sh = max(nl, sl + .17) > 0. ? shade(vShadow) : 1.;
  vec3 light = mix(vec3(1., .945, .85), vec3(1., .77, .50), uDusk) * (sunOn(vWorld) * 1.32) + vec3(1., .90, .76) * lampOn(vWorld);
  vec3 lit = light * mix(vec3(sh), vec3(sqrt(sh), sh, sh * sh), .12);

  /* Two layers of shine: the honed stone, and the thin polish on brow, nose and lips. */
  float nh = max(dot(N, H), 0.);
  float nv = max(dot(N, V), .001);
  float fresnel = .04 + .96 * pow(1. - max(dot(V, H), 0.), 5.);
  float rough = clamp(.36 + skin.r * .6 + cavity * .2, .34, .8);
  float a2 = pow(rough, 4.);
  float honed = a2 / (3.14159 * pow(nh * nh * (a2 - 1.) + 1., 2.));
  float p2 = pow(.24, 4.);
  float polish = p2 / (3.14159 * pow(nh * nh * (p2 - 1.) + 1., 2.));
  float vis = .25 / mix(nv, 1., .45) / mix(max(nl, .05), 1., .45);

  vec3 color = stone * diffuse * lit * mix(1., ao, .45);
  color += (honed * 1.3 + polish * .16) * vis * fresnel * max(nl, 0.) * lit * (1. - smoothstep(.05, .5, cavity));

  /* By the window: the sky from above, the pavement from below, and a green wall behind his shoulder. */
  float up = N.y * .5 + .5;
  vec3 room = mix(vec3(.150, .128, .100), vec3(.205, .238, .262), up);
  room += vec3(.060, .108, .084) * smoothstep(.35, -.8, N.z);
  /* The open street is on the left, where he looks. */
  room += vec3(.085, .088, .086) * max(dot(N, normalize(vec3(-.8, .25, .55))), 0.);
  color += stone * room * uSky * (.16 + .84 * ao);

  /* The disc behind him spills around his outline. It cannot reach the middle of the face. */
  float outline = pow(1. - max(dot(S, V), 0.), 2.4);
  float edge = outline * (.25 + .75 * pow(1. - nv, 1.6));
  float inner = smoothstep(.34, .16, abs(vObject.x + .02)) * smoothstep(.16, .3, vObject.z) * smoothstep(.36, .2, vObject.y) * smoothstep(-.8, -.6, vObject.y);
  color += uRimColor * edge * uRim * ao * smoothstep(-.1, .45, .55 - N.z) * (1. - .92 * inner);

  if (core) color *= vec3(.24, .17, .13);

  color = film(color * uExposure);
  color = mix(color * 12.92, 1.055 * pow(max(color, vec3(.0031308)), vec3(1. / 2.4)) - .055, step(.0031308, color));
  color += (hash2(gl_FragCoord.xy + 7.) - .5) / 255.;
  outColor = vec4(clamp(color, 0., 1.), 1.);
}
`

/** Writes depth only: hides the far side of the drawing and what is behind the face. */
export const depthVertex = /* glsl */ `
invariant gl_Position;
void main() {
  gl_Position = projectionMatrix * viewMatrix * (modelMatrix * vec4(position, 1.));
}
`
export const depthFragment = /* glsl */ `
precision highp float;
out vec4 outColor;
void main() {
  outColor = vec4(0.);
}
`

/** The light's view of him. Only the depth is used. */
export const lampFragment = /* glsl */ `
precision highp float;
out vec4 outColor;
void main() {
  outColor = vec4(1.);
}
`
