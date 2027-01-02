import * as THREE from "three";
import { CELLULAR_GLSL, NOISE_GLSL } from "./noise.ts";
import { RAMPS, type Ramp, type RampName } from "./palette.ts";

/** Screen size shared by every ink shader. Ink widths are in pixels at a height of 720. */
export const inkScreen = { value: new THREE.Vector2(1280, 720) };

export interface ToonOptions {
  map?: THREE.Texture;
  /** Sharpness of the painted highlight. Zero means a matt surface. */
  gloss?: number;
  /** How much the edges between tones wobble, and the size of the wobble. */
  brush?: number;
  brushScale?: number;
  /** Blend towards the sky colour, for distant scenery. */
  haze?: number;
  /** Least amount of light, so that a character never sinks into shadow. */
  lift?: number;
  /** Shader code that paints over `tone`. It may use `vLocal`, `normal`, `ramp`, and the noise functions. */
  pattern?: string;
}

/** Shades with four hand-picked tones instead of a smooth gradient. */
export function toonMaterial(paint: RampName | Ramp, o: ToonOptions = {}): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({
    map: o.map ?? null, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      ramp: { value: (typeof paint === "string" ? RAMPS[paint] : paint).map((c) => new THREE.Color(c)) },
      gloss: { value: o.gloss ?? 0 },
      brush: { value: new THREE.Vector2(o.brush ?? 0.1, o.brushScale ?? 3) },
      haze: { value: o.haze ?? 0 },
      lift: { value: o.lift ?? 0 },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLocal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLocal = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vLocal;
        uniform vec3 ramp[4];
        uniform vec2 brush;
        uniform float gloss, haze, lift;
        ${NOISE_GLSL}
        ${o.pattern ? CELLULAR_GLSL : ""}`)
      .replace("#include <map_fragment>", `
        vec3 paint = vec3(1.);
        #ifdef USE_MAP
          paint = texture2D(map, vMapUv).rgb;
        #endif`)
      .replace("#include <opaque_fragment>", `
        float lit = max(reflectedLight.directDiffuse.g, lift * (.55 + .45 * normal.y));
        lit += (valueNoise(vLocal * brush.y) * .6 + valueNoise(vLocal * brush.y * 2.7) * .4 - .5) * brush.x * 1.6 * step(.001, lit);
        float soft = fwidth(lit) * .8 + .004;
        vec3 tone = mix(ramp[0], ramp[1], smoothstep(.1 - soft, .1 + soft, lit));
        tone = mix(tone, ramp[2], smoothstep(.46 - soft, .46 + soft, lit));
        tone = mix(tone, ramp[3], smoothstep(.86 - soft, .86 + soft, lit));
        ${o.pattern ? `{ ${o.pattern} }` : ""}
        if (gloss > 0.) {
          vec3 halfway = normalize(directionalLights[0].direction + normalize(vViewPosition));
          float shine = pow(max(dot(normal, halfway), 0.), gloss);
          tone = mix(tone, ramp[3] + .25, smoothstep(.5, .56, shine) * step(.05, lit));
        }
        outgoingLight = mix(tone * paint, vec3(.36, .68, .95), haze);
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `toon${o.pattern ?? ""}`;
  return material;
}

const FADE_GLSL = /* glsl */ `
  uniform vec2 screen;
  uniform float reference;
  attribute float inkWidth;
  attribute vec3 inkColor;
  varying vec3 vInk;
  ${NOISE_GLSL}
  /* Ink gets thinner with distance, and its weight varies like a brush. */
  float inkPixels(vec3 at, float depth) {
    return inkWidth * (screen.y / 720.) * (.45 + 1.1 * valueNoise(at * 4.)) * clamp(reference / max(depth, .01), .22, 1.15);
  }`;
const INK_FRAGMENT = /* glsl */ `
  varying vec3 vInk;
  void main() {
    gl_FragColor = vec4(vInk, 1.);
    #include <colorspace_fragment>
  }`;

/** Draws the silhouette by pushing the back faces outwards. */
export const outlineMaterial = (reference: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: { screen: inkScreen, reference: { value: reference } },
  vertexShader: `${FADE_GLSL}
    void main() {
      vInk = inkColor;
      vec4 eye = modelViewMatrix * vec4(position, 1.);
      gl_Position = projectionMatrix * eye;
      vec2 away = (projectionMatrix * vec4(normalize(normalMatrix * normal), 0.)).xy;
      away /= max(length(away), 1e-4);
      gl_Position.xy += away * inkPixels(position, -eye.z) * 2. / screen * gl_Position.w;
    }`,
  fragmentShader: INK_FRAGMENT,
});

/** Draws hard edges as screen-facing strips. */
export const creaseMaterial = (reference: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { screen: inkScreen, reference: { value: reference } },
  vertexShader: `${FADE_GLSL}
    attribute vec3 other;
    attribute float turn;
    const float NEAR = .02;
    void main() {
      vInk = inkColor;
      vec4 here = modelViewMatrix * vec4(position, 1.);
      vec4 there = modelViewMatrix * vec4(other, 1.);
      if (here.z > -NEAR && there.z < -NEAR) { here = mix(here, there, (-NEAR - here.z) / (there.z - here.z)); }
      if (there.z > -NEAR && here.z < -NEAR) { there = mix(there, here, (-NEAR - there.z) / (here.z - there.z)); }
      vec4 a = projectionMatrix * here;
      vec4 b = projectionMatrix * there;
      vec2 along = (b.xy / b.w - a.xy / a.w) * screen;
      along /= max(length(along), 1e-4);
      a.xy += vec2(-along.y, along.x) * turn * inkPixels(position, -here.z) / screen * a.w;
      gl_Position = a;
    }`,
  fragmentShader: INK_FRAGMENT,
});
