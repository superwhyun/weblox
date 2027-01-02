import * as THREE from "three";
import { Armor } from "../../shared/armor.ts";
import { InkBatch } from "./InkBatch.ts";
import { INK } from "./palette.ts";
import { blend, capsule, carve, meshSdf, roundBox, type Sdf, type Triple } from "./sdf.ts";
import { toonMaterial } from "./toon.ts";

/** Bone lengths in metres. Together they make a standing height of 1.8, which matches the hit boxes. */
export const THIGH = 0.38;
export const SHIN = 0.38;
export const UPPER_ARM = 0.28;
export const FOREARM = 0.29;
export const ANKLE = 0.095;
export const HIP_HEIGHT = 0.84;
export const NECK = 0.54;
export const SHOULDER = { x: 0.2, y: 0.42 } as const;
const CELL = 0.02;
const LINE = 2.6;

const cloth = toonMaterial("red", { gloss: 22, brush: 0.06, brushScale: 5, lift: 0.22 });
/** What the local player wears in a replay, in the colour of their own score. */
const ownCloth = toonMaterial("blue", { gloss: 22, brush: 0.06, brushScale: 5, lift: 0.22 });
const visor = toonMaterial("visor", { gloss: 40, brush: 0.05, brushScale: 5, lift: 0.15 });

interface Piece { sdf: Sdf; centre: Triple; reach: Triple; material?: THREE.Material; }

function sculpt(...pieces: Piece[]): THREE.Group {
  const batch = new InkBatch(7, INK.enemy);
  for (const { sdf, centre: c, reach: r, material = cloth } of pieces) {
    const geometry = meshSdf(sdf, [c[0] - r[0], c[1] - r[1], c[2] - r[2]], [c[0] + r[0], c[1] + r[1], c[2] + r[2]], CELL);
    batch.add(geometry, material, { outline: LINE });
  }
  return batch.build();
}

/** Limbs hang straight down from their joint. */
const limb = (length: number, top: number, bottom: number): Piece => ({
  sdf: capsule([0, 0, 0], [0, -length, 0], top, bottom),
  centre: [0, -length / 2, 0], reach: [top + 0.04, length / 2 + top + 0.04, top + 0.04],
});

const head = blend(0.03,
  roundBox([0, 0.2, 0], [0.2, 0.215, 0.2], 0.1),
  roundBox([0, 0.32, -0.02], [0.215, 0.075, 0.225], 0.05),
  roundBox([0, 0.04, -0.06], [0.13, 0.06, 0.12], 0.04));

/**
 * Every limb is its own piece, so that ink lines fall where the pieces overlap.
 * The pieces are built once. Each avatar gets cheap copies.
 */
function buildParts() {
  return {
    body: sculpt(
      { sdf: blend(0.06, roundBox([0, 0.04, 0], [0.2, 0.1, 0.13], 0.07)), centre: [0, 0.04, 0], reach: [0.26, 0.16, 0.2] },
      { sdf: blend(0.07, capsule([-0.1, 0.38, 0], [0.1, 0.38, 0], 0.18), capsule([0, 0.36, 0], [0, 0.14, 0], 0.19, 0.15)), centre: [0, 0.28, 0], reach: [0.36, 0.36, 0.26] },
      { sdf: roundBox([0, 0.32, 0.22], [0.16, 0.17, 0.08], 0.05), centre: [0, 0.32, 0.22], reach: [0.22, 0.23, 0.14] },
      { sdf: roundBox([0, 0.14, 0], [0.19, 0.035, 0.165], 0.03), centre: [0, 0.14, 0], reach: [0.25, 0.08, 0.22], material: visor },
    ),
    head: sculpt(
      { sdf: carve(head, roundBox([0, 0.2, -0.22], [0.17, 0.05, 0.1], 0.02)), centre: [0, 0.2, 0], reach: [0.28, 0.28, 0.3] },
      { sdf: roundBox([0, 0.2, -0.13], [0.165, 0.05, 0.06], 0.02), centre: [0, 0.2, -0.13], reach: [0.22, 0.1, 0.11], material: visor },
      { sdf: roundBox([-0.21, 0.18, 0], [0.03, 0.07, 0.07], 0.025), centre: [-0.21, 0.18, 0], reach: [0.07, 0.11, 0.11] },
      { sdf: roundBox([0.21, 0.18, 0], [0.03, 0.07, 0.07], 0.025), centre: [0.21, 0.18, 0], reach: [0.07, 0.11, 0.11] },
    ),
    thigh: sculpt(limb(THIGH, 0.135, 0.1)),
    shin: sculpt({
      sdf: blend(0.04, capsule([0, 0, 0], [0, -SHIN, 0], 0.105, 0.085), roundBox([0, 0, -0.05], [0.085, 0.09, 0.07], 0.04)),
      centre: [0, -SHIN / 2, -0.02], reach: [0.15, SHIN / 2 + 0.15, 0.17],
    }),
    boot: sculpt({
      sdf: blend(0.04, roundBox([0, -0.02, -0.07], [0.1, 0.075, 0.19], 0.05), roundBox([0, 0.05, 0.03], [0.105, 0.09, 0.1], 0.05)),
      centre: [0, 0.02, -0.06], reach: [0.15, 0.17, 0.25],
    }),
    upperArm: sculpt(limb(UPPER_ARM, 0.1, 0.08)),
    forearm: sculpt(
      limb(FOREARM, 0.085, 0.066),
      { sdf: blend(0.03, capsule([0, -FOREARM, 0], [0, -FOREARM - 0.02, 0], 0.08)), centre: [0, -FOREARM - 0.01, 0], reach: [0.12, 0.13, 0.12] },
    ),
  };
}
/** Dresses a copy of the parts in one of the two colours. */
export function recolour(figure: THREE.Object3D, own: boolean): void {
  figure.traverse((part) => {
    if (part instanceof THREE.Mesh && (part.material === cloth || part.material === ownCloth)) { part.material = own ? ownCloth : cloth; }
  });
}
export type FighterParts = ReturnType<typeof buildParts>;

let shared: FighterParts | null = null;
export const fighterParts = (): FighterParts => (shared ??= buildParts());

const plate = toonMaterial("gunDark", { gloss: 30, brush: 0.08, brushScale: 6, lift: 0.2 });
const steel = toonMaterial("steel", { gloss: 50, brush: 0.08, brushScale: 6, lift: 0.25 });
const trim = toonMaterial("gunYellow", { gloss: 30, brush: 0.06, brushScale: 6, lift: 0.2 });
const slab = (centre: Triple, half: Triple, radius: number, material: THREE.Material): Piece => ({
  sdf: roundBox(centre, half, radius), centre, reach: [half[0] + 0.05, half[1] + 0.05, half[2] + 0.05], material,
});

/** Plates worn over the chest, in the space of the torso. Light armour is a dark vest, heavy armour is steel with shoulder guards. */
function buildArmor(armor: number): THREE.Group {
  if (armor === Armor.LIGHT) {
    return sculpt(slab([0, 0.31, -0.02], [0.215, 0.15, 0.205], 0.06, plate), slab([0, 0.36, -0.215], [0.11, 0.03, 0.025], 0.015, trim));
  }
  return sculpt(
    slab([0, 0.3, -0.02], [0.235, 0.19, 0.225], 0.07, steel), slab([0, 0.35, -0.235], [0.14, 0.085, 0.035], 0.025, plate),
    slab([0, 0.22, -0.24], [0.17, 0.02, 0.025], 0.012, trim), slab([0, 0.02, 0], [0.225, 0.07, 0.165], 0.05, plate),
    slab([-0.285, 0.46, 0], [0.1, 0.075, 0.135], 0.05, steel), slab([0.285, 0.46, 0], [0.1, 0.075, 0.135], 0.05, steel),
  );
}

const suits = new Map<number, THREE.Group>();
/** A copy of the plates for one kind of armour, or null for none. */
export function armorPlates(armor: number): THREE.Group | null {
  if (armor === Armor.NONE) { return null; }
  const suit = suits.get(armor) ?? buildArmor(armor);
  suits.set(armor, suit);
  return suit.clone();
}
