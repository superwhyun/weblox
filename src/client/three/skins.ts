import * as THREE from "three";
import type { SkinKey } from "../../shared/skins.ts";
import { Arm } from "../../shared/weapons.ts";
import type { Ramp, RampName } from "./palette.ts";
import { toonMaterial, type ToonOptions } from "./toon.ts";

/** Each part of a weapon plays one of these roles, so a skin needs only four surfaces to cover every weapon. */
type Role = "main" | "dark" | "black" | "accent";
const ROLES: Partial<Record<RampName, Role>> = { gunDark: "dark", gunBlack: "black", gunAccent: "accent", red: "accent", blue: "accent", orange: "accent" };

/** Weapons whose largest part is not painted in a main colour. Without this the skin would hardly show. */
const BODY: Partial<Record<number, RampName>> = { [Arm.PISTOL]: "gunDark", [Arm.SMG]: "blue" };

interface Surface extends ToonOptions { ramp: Ramp; }

/**
 * Patterns run on `vLocal`, which is metres in the space of the weapon, so they stay put while the weapon moves.
 * They change `tone`, the colour after the four-tone shading. What they add on top of it seems to glow.
 */
const LAVA = /* glsl */ `
  vec3 at = vLocal * 21.;
  at += .5 * vec3(valueNoise(at * 1.7), valueNoise(at * 1.7 + 9.), valueNoise(at * 1.7 + 17.));
  vec2 near = cellular(at);
  float crack = near.y - near.x;
  float heat = .75 + .5 * valueNoise(vLocal * 9. + 4.);
  tone = mix(tone, vec3(.55, .035, .004), 1. - smoothstep(.2 * heat, .23 * heat, crack));
  tone = mix(tone, vec3(1., .2, .012), 1. - smoothstep(.115 * heat, .14 * heat, crack));
  tone = mix(tone, vec3(1., .72, .12), 1. - smoothstep(.04 * heat, .06 * heat, crack));`;
/** Hard bands, the way comics draw polished metal. They slide along the surface as the weapon turns. */
const GOLD = /* glsl */ `
  vec3 mirrored = reflect(-normalize(vViewPosition), normal);
  float band = fract(dot(vLocal, vec3(2.3, 5.2, 3.1)) + mirrored.x * .55 + mirrored.y * .8);
  tone = mix(tone, ramp[1], smoothstep(.5, .52, band) * (1. - smoothstep(.66, .68, band)) * .75);
  tone = mix(tone, ramp[3] + .12, smoothstep(.1, .12, band) * (1. - smoothstep(.2, .22, band)));
  tone = mix(tone, ramp[3] + .12, smoothstep(.25, .265, band) * (1. - smoothstep(.28, .295, band)));`;
/** Flat shards, each with its own tint, white seams between them, and frost on top. */
const ICE = /* glsl */ `
  vec3 cell;
  vec2 near = cellular(vLocal * vec3(19., 19., 11.), cell);
  float tint = hash31(cell + 3.);
  tone = mix(tone, ramp[1], step(.68, tint) * .6);
  tone = mix(tone, ramp[3], step(tint, .3) * .75);
  tone = mix(tone, vec3(1.), 1. - smoothstep(.035, .055, near.y - near.x));
  float frost = smoothstep(.35, .9, normal.y) * .55 + valueNoise(vLocal * 55.) * .5;
  tone = mix(tone, vec3(.93, .98, 1.), smoothstep(.72, .76, frost));`;

const LOOKS: Record<SkinKey, Record<Role, Surface>> = {
  lava: {
    main: { ramp: ["#1d1216", "#33202a", "#513238", "#7a4c48"], pattern: LAVA, lift: 0.2 },
    dark: { ramp: ["#120c10", "#21171d", "#35262c", "#553d40"], gloss: 30 },
    black: { ramp: ["#0c080b", "#181116", "#281d22", "#443236"], gloss: 30 },
    accent: { ramp: ["#c22a04", "#f2540a", "#ff8a1c", "#ffd257"], lift: 0.5 },
  },
  gold: {
    main: { ramp: ["#8a4a08", "#c27c12", "#f0b429", "#fff0a0"], pattern: GOLD, gloss: 40, lift: 0.2 },
    dark: { ramp: ["#5e2f08", "#8c5410", "#bb7f1e", "#f1c75a"], pattern: GOLD, gloss: 40, lift: 0.15 },
    black: { ramp: ["#2a0a12", "#4a121f", "#6e1c2e", "#a83a4a"], gloss: 30 },
    accent: { ramp: ["#a5a08e", "#d6d0ba", "#f6f1de", "#ffffff"], gloss: 50, lift: 0.2 },
  },
  ice: {
    main: { ramp: ["#4a8fc4", "#7cc0e6", "#b4e4f7", "#ecfbff"], pattern: ICE, gloss: 70, lift: 0.3 },
    dark: { ramp: ["#173a66", "#235a90", "#3a83bd", "#7fc4e8"], pattern: ICE, gloss: 50, lift: 0.15 },
    black: { ramp: ["#0e2240", "#17365e", "#245080", "#4a86b8"], gloss: 40 },
    accent: { ramp: ["#0894b8", "#12c2dc", "#4ceaf2", "#d0ffff"], gloss: 50, lift: 0.5 },
  },
};

const made = new Map<string, THREE.MeshLambertMaterial>();

/** What a part of `arm` that is normally painted `name` looks like in a skin. */
export function skinMaterial(skin: SkinKey, arm: number, name: RampName): THREE.MeshLambertMaterial {
  const role = BODY[arm] === name ? "main" : ROLES[name] ?? "main";
  const key = `${skin}/${role}`;
  const known = made.get(key);
  if (known) { return known; }
  const { ramp, ...options } = LOOKS[skin][role];
  const material = toonMaterial(ramp, { brush: 0.1, brushScale: 16, ...options });
  made.set(key, material);
  return material;
}
