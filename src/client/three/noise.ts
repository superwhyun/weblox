/** Value noise shared by the brush-like edges, the ink lines, and the sky. */
export const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * .1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float valueNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  return valueNoise(p) * .5 + valueNoise(p * 2.03 + 7.) * .25 + valueNoise(p * 4.1 + 3.) * .125 + valueNoise(p * 8.2) * .0625;
}`;

/** Distance to the nearest and the second nearest of scattered points, and which one is nearest. Needs NOISE_GLSL. */
export const CELLULAR_GLSL = /* glsl */ `
vec2 cellular(vec3 p, out vec3 cell) {
  vec3 i = floor(p), f = fract(p);
  vec2 best = vec2(9.);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 o = vec3(x, y, z), c = i + o;
    vec3 away = o + vec3(hash31(c), hash31(c + 31.7), hash31(c + 71.3)) * .9 - f;
    float d = length(away);
    if (d < best.x) { best = vec2(d, best.x); cell = c; } else if (d < best.y) { best.y = d; }
  }
  return best;
}
vec2 cellular(vec3 p) { vec3 cell; return cellular(p, cell); }`;

/** Repeatable random numbers, so the scenery looks the same every time. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}
