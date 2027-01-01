import * as THREE from "three";
import { NOISE_GLSL } from "./noise.ts";

const WIDTH = 6144;
const HEIGHT = 1536;
/** Lowest elevation painted, in radians. Everything below repeats it. */
const HORIZON = -0.12;

/** Clouds are heaps of circles pushed around by noise, then filled with four flat tones. */
const PAINT = /* glsl */ `
varying vec2 vUv;
${NOISE_GLSL}
const float HORIZON = ${HORIZON};
float heap(vec2 p, float seed) {
  float d = 1e3;
  for (int i = 0; i < 9; i++) {
    float f = float(i);
    float x = (f - 4.) * .2;
    float top = .34 * exp(-x * x * 2.2) * (.6 + .8 * hash31(vec3(f, seed, 1.)));
    vec2 centre = vec2(x + .07 * (hash31(vec3(f, seed, 2.)) - .5), top * .75);
    d = min(d, length(p - centre) - (.1 + .16 * hash31(vec3(f, seed, 3.)) * exp(-x * x * 1.5) + top * .25));
  }
  return max(d, -p.y - .1 - .05 * sin(p.x * 9. + seed));
}
void main() {
  float azimuth = vUv.x * 6.2832;
  float elevation = mix(HORIZON, 1.5708, vUv.y);
  vec3 c = mix(vec3(.42, .80, .97), vec3(.13, .55, .95), smoothstep(-.02, .62, elevation));
  c = mix(c, vec3(.06, .40, .88), smoothstep(.5, 1.3, elevation));
  vec3 dir = vec3(cos(azimuth) * cos(elevation), sin(elevation), sin(azimuth) * cos(elevation));
  c *= 1. + .07 * step(.52, fbm(dir * vec3(3., 9., 3.) + 2.));
  for (int i = 0; i < 15; i++) {
    float f = float(i);
    float upper = step(10., f);
    float a = mix(f / 10., (f - 10.) / 5. + .05, upper) * 6.2832 + hash31(vec3(f, 5., 1.)) * .4;
    float e = mix(.17, .66, upper) + .2 * hash31(vec3(f, 2., 8.));
    float size = mix(.42, .30, upper) * (.65 + .7 * hash31(vec3(f, 9., 4.)));
    vec2 p = vec2((mod(azimuth - a + 3.1416, 6.2832) - 3.1416) * cos(e), elevation - e) / size;
    if (abs(p.x) > 1.7 || abs(p.y) > 1.2) { continue; }
    p.y += p.x * .18 * (hash31(vec3(f, 1., 1.)) - .3);
    vec3 grain = vec3(p * 2.6, f * 3.);
    p += (vec2(fbm(grain), fbm(grain + 9.)) - .47) * .26;
    p += (vec2(valueNoise(grain * 3.), valueNoise(grain * 3. + 5.)) - .5) * .05;
    float d = heap(p, f);
    if (d < .022) { c = mix(c, vec3(.50, .90, .98), .85); }
    if (d < 0.) {
      c = vec3(.60, .80, .95);
      if (heap(p + vec2(.018, -.03), f) < -.01 + .03 * fbm(grain * 2.)) { c = vec3(.80, .91, .985); }
      if (heap(p + vec2(.05, -.085), f) < 0.) { c = vec3(.95, .98, 1.); }
    }
  }
  gl_FragColor = vec4(c, 1.);
}`;

/** Paints the sky once into a texture, because drawing the clouds every frame would be slow. */
export function createSky(gl: THREE.WebGLRenderer): THREE.Mesh {
  const target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { depthBuffer: false });
  target.texture.wrapS = THREE.RepeatWrapping;
  const painter = new THREE.ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }",
    fragmentShader: PAINT, depthTest: false, depthWrite: false,
  });
  const canvas = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), painter);
  canvas.frustumCulled = false;
  const previous = gl.getRenderTarget();
  gl.setRenderTarget(target);
  gl.render(canvas, new THREE.Camera());
  gl.setRenderTarget(previous);
  painter.dispose();

  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { painting: { value: target.texture } },
    vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `
      varying vec3 vDir;
      uniform sampler2D painting;
      void main() {
        vec3 d = normalize(vDir);
        float v = (asin(d.y) - ${HORIZON}) / (1.5708 - ${HORIZON});
        // The colours are stored as they should appear, so they skip the output conversion.
        gl_FragColor = vec4(texture2D(painting, vec2(atan(d.z, d.x) / 6.2832, v)).rgb, 1.);
      }`,
  }));
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  return dome;
}
