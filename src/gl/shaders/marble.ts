import { DARK, FRONTS, LIGHT, NOISE } from './chunks'

export const marbleVertex = /* glsl */ `
invariant gl_Position;
in vec3 aSmooth;
in vec4 aBake;
${NOISE}
${FRONTS}
${LIGHT}
out vec3 vWorld;
out vec3 vNormal;
out vec3 vSmooth;
out vec3 vShadow;
out vec3 vObject;
out vec2 vBake;
out vec2 vFront;
out vec3 vVein;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.);
  mat3 turn = mat3(modelMatrix);
  vWorld = world.xyz;
  vNormal = normalize(turn * normal);
  vSmooth = normalize(turn * aSmooth);
  vShadow = shadowCoord(world.xyz, vNormal);
  vec3 p = position;
  vObject = p;
  vBake = aBake.rg;
  vFront = vec2(frontBreak(p), frontFill(p));

  /* Veins are smooth fields here and become thin lines per pixel. */
  vec3 q = p * 1.15 + vec3(3.1, 7.7, 1.3);
  float w = fbm(q * 1.2);
  vVein = vec3(
    q.x * .8 + q.y * 1.25 - q.z * .5 + w * 3.4,
    q.y * .6 - q.x * 1.4 + q.z * .9 + fbm(q * 2.1 + 4.) * 3.,
    fbm(q * .9 + 20.)
  );
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

export const marbleFragment = /* glsl */ `
precision highp float;
${NOISE}
${LIGHT}
${DARK}
uniform vec3 uEye;
uniform vec3 uRimColor;
uniform float uRim;
uniform float uBreak;
uniform float uFill;
uniform float uExposure;
uniform int uTaps;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vSmooth;
in vec3 vShadow;
in vec3 vObject;
in vec2 vBake;
in vec2 vFront;
in vec3 vVein;
out vec4 outColor;

float shade(vec3 c) {
  if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1. || c.z > 1.) return 1.;
  float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float sum = 0.;
  for (int i = 0; i < uTaps; i++) {
    float r = sqrt((float(i) + .5) / float(uTaps)) * 2.6;
    float a = float(i) * 2.39996 + spin;
    sum += textureLod(uShadow, vec3(c.xy + vec2(cos(a), sin(a)) * r * uShadowTexel, c.z - .0009), 0.);
  }
  return sum / float(uTaps);
}

float vein(float field, float width) {
  float d = abs(fract(field) - .5);
  return 1. - smoothstep(0., width, d);
}

vec3 film(vec3 x) {
  return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
}

void main() {
  /* Stone is there if the letters have not taken it yet, or if it has already grown back. */
  float grain = (hash2(floor(gl_FragCoord.xy * .75)) - .5) * .035;
  bool standing = vFront.x + grain >= uBreak * 1.04 - .02;
  bool grown = vFront.y + grain < uFill * 1.06 - .03;
  if (!standing && !grown) discard;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 S = normalize(vSmooth);
  vec3 V = normalize(uEye - vWorld);
  vec3 L = normalize(uKey - vWorld);
  vec3 H = normalize(L + V);
  float ao = vBake.x * vBake.x;
  float cavity = vBake.y;

  /* Carrara: warm white, cool grey veins, dust that settled in the chisel marks. */
  float v1 = vein(vVein.x * .5, .05 + .12 * vVein.z) * smoothstep(.40, .62, vVein.z);
  float v2 = vein(vVein.y * .38 + .2, .05) * smoothstep(.62, .38, vVein.z);
  float cloud = smoothstep(.30, .70, vVein.z);
  vec3 stone = mix(vec3(.74, .70, .635), vec3(.60, .585, .555), cloud);
  stone = mix(stone, vec3(.27, .27, .275), clamp(v1 * .2 + v2 * .16, 0., 1.));
  stone *= mix(vec3(1.), vec3(.38, .325, .27), smoothstep(.10, .70, cavity));
  float speck = hash(floor(vObject * 420.));
  stone *= .955 + .09 * speck;

  float nl = dot(N, L);
  float sl = dot(S, L);
  float sh = shade(vShadow);

  /* Light walks a little way through marble, red furthest: soft terminator, crisp chisel work. */
  vec3 wrap = vec3(.17, .145, .12);
  vec3 through = max((vec3(sl) + wrap) / (1. + wrap), 0.);
  vec3 diffuse = mix(vec3(max(nl, 0.)), through, vec3(.36, .33, .30));
  vec3 shadowTint = mix(vec3(sh), vec3(sqrt(sh), sh, sh * sh), .12);
  float reach = falloff(vWorld);
  vec3 light = vec3(1., .962, .90) * uPower * reach;

  /* Two layers of shine: the honed stone, and the thin polish on brow, nose and lips. */
  float nh = max(dot(N, H), 0.);
  float nv = max(dot(N, V), .001);
  float fresnel = .04 + .96 * pow(1. - max(dot(V, H), 0.), 5.);
  float rough = mix(.44, .66, clamp(cavity * 1.6 + speck * .14, 0., 1.));
  float a2 = pow(rough, 4.);
  float honed = a2 / (3.14159 * pow(nh * nh * (a2 - 1.) + 1., 2.));
  float p2 = pow(.23 + speck * .05, 4.);
  float polish = p2 / (3.14159 * pow(nh * nh * (p2 - 1.) + 1., 2.));
  float vis = .25 / mix(nv, 1., .45) / mix(max(nl, .05), 1., .45);

  vec3 color = stone * diffuse * shadowTint * light * mix(1., ao, .45);
  color += (honed * 1.3 + polish * .16) * vis * fresnel * max(nl, 0.) * sh * light * (1. - smoothstep(.05, .5, cavity));

  /* The room is almost dark. */
  vec3 sky = mix(vec3(.030, .028, .027), vec3(.085, .086, .09), N.y * .5 + .5);
  color += stone * sky * uFillLight * 7. * ao;
  /* A weak kicker from behind his shoulder, only to separate curls from the dark. */
  float kick = max(dot(N, normalize(vec3(.75, .5, -.35))), 0.);
  color += stone * vec3(.92, .96, 1.) * kick * kick * uFillLight * .75 * ao;

  /* The disc behind him spills around his outline. It cannot reach the middle of the face. */
  float outline = pow(1. - max(dot(S, V), 0.), 2.4);
  float edge = outline * (.25 + .75 * pow(1. - nv, 1.6));
  float inner = smoothstep(.34, .16, abs(vObject.x - .02)) * smoothstep(.22, .36, vObject.z) * smoothstep(.36, .2, vObject.y);
  color += uRimColor * edge * uRim * 1.5 * ao * smoothstep(-.1, .45, .55 - N.z) * (1. - .92 * inner);

  color = film(color * uExposure);
  color = mix(color * 12.92, 1.055 * pow(max(color, vec3(.0031308)), vec3(1. / 2.4)) - .055, step(.0031308, color));
  color = mix(vec3(.0235, .0196, .0196), color, outOfDark(vObject));
  color += (hash2(gl_FragCoord.xy + 7.) - .5) / 255.;
  outColor = vec4(color, 1.);
}
`

/** Writes depth only: hides the far side of the drawing and the letters behind the face. */
export const depthVertex = /* glsl */ `
invariant gl_Position;
void main() { gl_Position = projectionMatrix * viewMatrix * (modelMatrix * vec4(position, 1.)); }
`
export const depthFragment = /* glsl */ `
precision highp float;
out vec4 outColor;
void main() { outColor = vec4(0.); }
`

/** The lamp's view of him: depth for the stone, plus a packed copy vertex shaders can read. */
export const lampFragment = /* glsl */ `
precision highp float;
out vec4 outColor;
void main() {
  vec4 p = fract(gl_FragCoord.z * vec4(1., 255., 65025., 16581375.));
  outColor = p - p.yzww * vec4(1. / 255., 1. / 255., 1. / 255., 0.);
}
`
