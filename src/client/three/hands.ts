import * as THREE from "three";
import { InkBatch } from "./InkBatch.ts";
import { INK, type RampName } from "./palette.ts";
import { blend, capsule, meshSdf, roundBox, type Sdf, type Triple } from "./sdf.ts";
import { toonMaterial } from "./toon.ts";

/** Hands and sleeves for the first-person view, in the same centimetre space as the weapons (x right, y up, z back). */
const CM = 0.01;
const FINGER = 1.35;

const materials = {
  skin: toonMaterial("skin", { brush: 0.08, brushScale: 20 }),
  glove: toonMaterial("glove", { brush: 0.1, brushScale: 18, gloss: 24 }),
  sleeve: toonMaterial("sleeve", { brush: 0.14, brushScale: 9 }),
  strap: toonMaterial("gunAccent", { brush: 0.06, brushScale: 18 }),
} satisfies Partial<Record<RampName | "strap", THREE.Material>>;

class HandBuilder {
  private readonly batch = new InkBatch(0.9, INK.hand);

  part(material: keyof typeof materials, sdf: Sdf, lo: Triple, hi: Triple, outline: number, cell = 0.3): this {
    const geometry = meshSdf(sdf, lo, hi, cell).scale(CM, CM, CM);
    this.batch.add(geometry, materials[material], { outline, color: material === "sleeve" ? "#06210c" : INK.hand });
    return this;
  }

  /** A bent finger through the given joints. */
  finger(joints: readonly Triple[], radius = FINGER, outline = 2.2): this {
    const bones = joints.slice(1).map((joint, i) => capsule(joints[i]!, joint, radius * (1 - i * 0.07), radius * (0.93 - i * 0.07)));
    const reach = radius + 1;
    const lo = [0, 1, 2].map((k) => Math.min(...joints.map((j) => j[k]!)) - reach) as unknown as Triple;
    const hi = [0, 1, 2].map((k) => Math.max(...joints.map((j) => j[k]!)) + reach) as unknown as Triple;
    return this.part("skin", blend(0.5, bones[0]!, ...bones.slice(1)), lo, hi, outline, 0.25);
  }

  sleeve(wrist: Triple, elbow: Triple, startRadius: number, endRadius: number, seed: number): this {
    const reach = endRadius + 3;
    const lo = [0, 1, 2].map((k) => Math.min(wrist[k]!, elbow[k]!) - reach) as unknown as Triple;
    const hi = [0, 1, 2].map((k) => Math.max(wrist[k]!, elbow[k]!) + reach) as unknown as Triple;
    return this.part("sleeve", sleeveShape(wrist, elbow, startRadius, endRadius, seed), lo, hi, 3.2, 0.55);
  }

  build(): THREE.Group { return this.batch.build(); }
}

const zigzag = (v: number): number => Math.abs((((v % 1) + 1) % 1) - 0.5) * 2;

/** A tube of cloth with a cuff and pressed-in folds that wind around the arm. */
function sleeveShape(a: Triple, b: Triple, r1: number, r2: number, seed: number): Sdf {
  const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const length = axis.length();
  const d = axis.normalize().toArray();
  const u = new THREE.Vector3(0, 1, 0).cross(axis).normalize().toArray();
  const w = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(...u)).toArray();
  return (x, y, z) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
    const t = px * d[0]! + py * d[1]! + pz * d[2]!;
    const s = px * u[0]! + py * u[1]! + pz * u[2]!;
    const c = px * w[0]! + py * w[1]! + pz * w[2]!;
    const angle = Math.atan2(c, s);
    const k = Math.max(0, Math.min(1, t / length));
    const fold = zigzag(t * 0.085 + 0.32 * Math.sin(angle + seed) + 0.14 * Math.sin(angle * 2 + seed * 2));
    const ripple = zigzag(t * 0.15 - 0.4 * Math.sin(angle + seed * 3));
    let radius = r1 + (r2 - r1) * k ** 0.7 + (fold * fold * 1.5 + ripple * 0.5 - 0.7) * Math.min(1, t / 5 + 0.25);
    if (t < 3.6) { radius = r1 + 1.1 + 0.3 * Math.sin(angle * 3 + seed); }
    if (t > 3.1 && t < 3.9) { radius -= 0.9; }
    return Math.max((Math.hypot(s, c) - radius) * 0.7, -t, t - length);
  };
}

/** Left hand holding a bar that runs forward, such as the front of the rifle. `f` is the middle of the grip. */
export function supportHand(f: number): THREE.Group {
  const z = -f;
  const h = new HandBuilder();
  // Back of the hand lies along the left side, with four knuckles along its lower edge.
  const rows = [4.6, 1.6, -1.4, -4.2].map((o) => z - o);
  h.part("glove", blend(1.5,
    roundBox([-4.1, -2.5, z + 0.4], [1.25, 2.5, 5], 1.2),
    capsule([-4.7, -3.6, z + 5], [-5.2, -5.4, z + 9.5], 2.5, 2.7),
    ...rows.map((r) => capsule([-3.9, -4.6, r], [-2.1, -6, r], 1.55, 1.5)),
  ), [-10, -11, z - 9], [1, 3, z + 13], 2.8);
  for (const r of rows) { h.finger([[-2.3, -6, r], [1.4, -6.1, r], [4, -4, r - 0.1], [4, -0.8, r - 0.2]]); }
  // Thumb lies forward along the top edge.
  h.part("glove", blend(0.8, capsule([-4.6, -0.6, z + 3.6], [-4.3, 1.9, z + 0.2], 1.9, 1.6)), [-8, -4, z - 3], [-1, 5, z + 7], 2.4);
  h.finger([[-4.3, 1.9, z + 0.4], [-4, 2.7, z - 3.2], [-3.7, 2.9, z - 5.8]], 1.5);
  h.part("strap", roundBox([-5.5, -4.9, z + 7.6], [2.9, 3, 0.8], 0.7), [-10, -9.5, z + 5.5], [-1, 0, z + 9.5], 1.8);
  return h.sleeve([-5.8, -6.6, z + 10], [-17, -28, z + 38], 3.7, 7.4, 0.8).build();
}

/** Right hand around an upright grip whose top is at the origin and which leans back slightly. */
export function gripHand(arm: { elbow: Triple; raise?: number } = { elbow: [14, -34, 36] }): THREE.Group {
  const top = arm.raise ?? 0;
  const h = new HandBuilder();
  const rows = [-4.6, -7.1, -9.4].map((y) => y + top);
  h.part("glove", blend(1.6,
    roundBox([2.6, -6.4 + top, 4.4], [1.5, 4, 3.2], 1.4),
    capsule([0, -2.8 + top, 6.6], [1.6, -8.4 + top, 7.6], 2.3, 2.4),
    ...rows.map((y) => capsule([3.3, y, 2.4], [3.1, y, -1], 1.6, 1.45)),
  ), [-5, -15 + top, -5], [9, 3 + top, 13], 2.8);
  for (const y of rows) { h.finger([[3.1, y, -0.8], [1.4, y + 0.1, -3.4], [-1.9, y + 0.2, -2.9], [-3, y + 0.2, -0.2]]); }
  // Index finger on the trigger, thumb around the back.
  h.finger([[3.2, -2.6 + top, 1.6], [3.1, -2.7 + top, -2.4], [1.6, -3.7 + top, -5.4]]);
  h.part("glove", capsule([-0.6, -2.2 + top, 7], [-2.6, -1.9 + top, 4.4], 1.8, 1.5), [-6, -6 + top, 1], [3, 2 + top, 11], 2.2);
  h.finger([[-2.5, -1.9 + top, 4.6], [-3.2, -1.9 + top, 1.4], [-2.9, -2.1 + top, -1.4]], 1.45);
  const wrist: Triple = [2.6, -9.6 + top, 10];
  h.part("strap", roundBox([2.3, -8.9 + top, 8.9], [3, 2.8, 0.8], 0.7), [-3, -14 + top, 6.5], [7, -4 + top, 11.5], 1.8);
  return h.sleeve(wrist, arm.elbow, 3.7, 7.4, 2.2).build();
}
