import * as THREE from "three";
import { Slot } from "../../shared/weapons.ts";
import { extrude, polygon } from "./geometry.ts";
import { InkBatch, type InkOptions } from "./InkBatch.ts";
import { INK, type RampName } from "./palette.ts";
import { toonMaterial } from "./toon.ts";

/**
 * Weapons are modelled in centimetres: f runs forward along the barrel, y runs up.
 * Most parts are side profiles cut from a slab with chamfered edges.
 */
type Point = readonly [number, number];
const CM = 0.01;
const DARK: ReadonlySet<RampName> = new Set(["gunDark", "gunBlack"]);

const materials = new Map<RampName, THREE.MeshLambertMaterial>();
function weaponMaterial(name: RampName): THREE.MeshLambertMaterial {
  const known = materials.get(name);
  if (known) { return known; }
  const material = toonMaterial(name, { brush: 0.1, brushScale: 16, gloss: DARK.has(name) ? 30 : 60 });
  materials.set(name, material);
  return material;
}

/** Builds one weapon part by part. `ink` scales every line, since the opponent's gun is seen from afar. */
class Workbench {
  private readonly batch: InkBatch;

  constructor(private readonly ink: number) { this.batch = new InkBatch(ink < 1 ? 6 : 0.9, INK.gun); }

  add(geometry: THREE.BufferGeometry, ramp: RampName, o: InkOptions = {}): this {
    geometry.scale(CM, CM, CM).computeVertexNormals();
    this.batch.add(geometry, weaponMaterial(ramp), {
      color: DARK.has(ramp) ? INK.black : INK.gun, ...o,
      outline: (o.outline ?? 2.8) * this.ink, crease: this.ink < 1 ? 0 : (o.crease ?? 1.2),
    });
    return this;
  }

  slab(ramp: RampName, outline: readonly Point[], width: number, bevel: number, o?: InkOptions, holes: readonly (readonly Point[])[] = [], x = 0): this {
    return this.add(extrude(outline, width, bevel, holes).rotateY(Math.PI / 2).translate(x, 0, 0), ramp, o);
  }

  tube(ramp: RampName, from: number, length: number, y: number, radius: number, sides: number, o?: InkOptions): this {
    const geometry = new THREE.CylinderGeometry(radius, radius, length, sides).toNonIndexed();
    return this.add(geometry.rotateX(-Math.PI / 2).translate(0, y, -(from + length / 2)), ramp, o);
  }

  ring(ramp: RampName, f: number, y: number, outer: number, inner: number, depth: number, sides: number, o?: InkOptions): this {
    const turn = Math.PI / sides;
    return this.add(extrude(polygon(outer, sides, turn), depth, 0.25, [polygon(inner, sides, turn)]).translate(0, y, -f), ramp, o);
  }

  bolts(points: readonly Point[], halfWidth: number, radius = 0.7): this {
    for (const [f, y] of points) {
      for (const side of [-1, 1]) {
        const head = new THREE.CylinderGeometry(radius, radius, 0.5, 8).toNonIndexed();
        this.add(head.rotateZ(Math.PI / 2).translate(side * halfWidth, y, -f), "gunBlack", { outline: 1.1, crease: 0 });
      }
    }
    return this;
  }

  finish(): THREE.Group { return this.batch.build(); }
}

const box = (f0: number, f1: number, y0: number, y1: number): Point[] => [[f0, y0], [f1, y0], [f1, y1], [f0, y1]];

function rifleBody(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("gunYellow", [[-10, 1], [-10, 5], [-7, 7], [22, 7], [26, 5], [26, 1]], 5.6, 0.9);
  w.slab("gunDark", [[-9, 1.4], [12, 1.4], [11, -2.4], [7, -3.6], [-6, -3.6], [-9, -1]], 4.6, 0.5);
  w.slab("gunDark", [[24, 6.4], [24, -1], [27, -2.6], [43, -1.6], [46, 1], [46, 5.4], [44, 6.4]], 5, 0.8, {}, [
    [[28, 0.4], [32, 0.6], [31, 2.6], [27.4, 2.6]], [[34, 0.7], [38, 0.9], [37, 2.8], [33.4, 2.7]], [[40, 1], [43.4, 1.3], [42.6, 3], [39.4, 2.9]],
  ]);
  w.slab("gunYellow", [[25.5, 7.4], [41, 7.2], [43, 5.6], [42, 4.3], [25.5, 4]], 5.9, 0.7);
  // Rail with teeth.
  w.slab("gunBlack", [[-7, 6.8], [40, 6.8], [39, 8], [-6, 8]], 2.6, 0.25);
  for (let f = -5; f < 39; f += 2.2) { w.slab("gunDark", [[f, 7.9], [f + 1.25, 7.9], [f + 1.1, 9], [f + 0.15, 9]], 3.1, 0.2, { outline: 1.1, crease: 0 }); }
  // Barrel and muzzle brake.
  w.tube("gunBlack", 46, 12, 3.2, 1.15, 10).tube("gunDark", 50, 2, 3.2, 1.7, 8).tube("gunDark", 56, 7, 3.2, 2, 8);
  for (const f of [57.6, 59.8]) { w.slab("gunBlack", box(f, f + 1.2, 2.5, 3.9), 4.3, 0.1, { outline: 1, crease: 0 }); }
  // Grip, trigger, and guard.
  w.slab("gunBlack", [[-5.5, -3], [1, -3], [-0.5, -7], [-1.6, -13], [-8, -13.4], [-7.4, -8]], 3.8, 0.9);
  w.slab("gunDark", [[1, -3.2], [10, -3.2], [9, -7.2], [2, -7.2]], 1.4, 0.25, {}, [[[2.4, -3.9], [8.6, -3.9], [8, -6.3], [3, -6.3]]]);
  w.slab("gunAccent", [[4.4, -3], [5.6, -3], [5, -5.8], [3.9, -6]], 0.9, 0.2, { outline: 1.4 });
  // Stock.
  w.slab("gunYellow", [[-9, 5.4], [-9, -0.4], [-15, -0.8], [-19, -4.6], [-32, -7.4], [-33, 5.4], [-29, 7]], 5.9, 1.2, {}, [[[-20, 0.6], [-27, 0.2], [-27.6, -3.2], [-22.4, -2.4]]]);
  w.slab("gunLight", [[-12.5, 7.3], [-30, 8.6], [-31, 6.6], [-29, 4.4], [-13, 4.4]], 6.5, 0.9);
  w.slab("gunDark", [[-32.4, 8], [-36, 7.4], [-37, 0], [-36, -8], [-32, -8.4]], 6.3, 0.7);
  // Ejection port, stripes, and bolts.
  w.slab("gunBlack", [[3, 2.6], [13, 2.6], [14, 3.6], [13, 5.6], [3, 5.6]], 5.9, 0.15, { outline: 1.4 });
  w.slab("gunDark", [[4.4, 3.2], [11.6, 3.2], [12, 3.8], [11.4, 5], [4.4, 5]], 6.1, 0.1, { outline: 0 });
  for (const f of [16, 18.8]) { w.slab("gunAccent", [[f, 2], [f + 1.6, 2], [f + 4.4, 6], [f + 2.8, 6]], 5.9, 0.1, { outline: 0, crease: 1 }); }
  w.bolts([[-6, 3], [-12, 1.6]], 2.95).bolts([[1, -0.6], [-4, -0.8], [8.6, -0.4]], 2.35);
  // Sights.
  w.slab("gunDark", [[1, 9], [13, 9], [12, 10.6], [2, 10.6]], 3.8, 0.4).ring("gunDark", 7.5, 13.2, 3.6, 2.8, 2.6, 6);
  w.slab("gunAccent", [[9.4, 10.4], [12, 10.4], [11.4, 11.8], [9.8, 11.8]], 2.4, 0.3, { outline: 1.4 });
  w.slab("gunDark", [[34, 9], [38, 9], [37.4, 10.4], [34.6, 10.4]], 2.4, 0.3);
  w.slab("gunAccent", [[35.4, 10.2], [36.6, 10.2], [36.3, 13], [35.7, 13]], 0.8, 0.12, { outline: 1.4 });
  return w.finish();
}

function rifleMagazine(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("gunDark", [[10, -1.6], [17, -1.6], [18.4, -9], [21.6, -17], [14.6, -19.4], [11.4, -10]], 3.6, 0.6);
  for (let i = 0; i < 3; i++) {
    const y = -5.4 - i * 3.6;
    const f = 11.6 + i * i * 0.55 + i * 0.5;
    w.slab("gunBlack", [[f, y], [f + 5.6, y + 0.3], [f + 5.9, y - 0.7], [f + 0.3, y - 1]], 4, 0.15, { outline: 1, crease: 0 });
  }
  return w.slab("gunYellow", [[14, -18.6], [22.3, -16.2], [22.8, -18.2], [13.8, -20.8]], 4.4, 0.5).finish();
}

function pistolBody(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("gunDark", [[-5, 2.6], [-5, 6], [-3.6, 7], [15, 7], [16.6, 5.8], [16.6, 2.6]], 3.6, 0.6);
  for (let i = 0; i < 4; i++) { w.slab("gunBlack", [[-3.8 + i * 1.3, 3.2], [-3.2 + i * 1.3, 3.2], [-2.6 + i * 1.3, 6.3], [-3.2 + i * 1.3, 6.3]], 3.8, 0.08, { outline: 0, crease: 0.9 }); }
  w.slab("gunBlack", box(4, 9.5, 4.6, 6.8), 3.8, 0.12, { outline: 1.2 });
  w.slab("gunAccent", [[-4.6, 2.8], [15.4, 2.8], [15.4, 0.2], [6, -0.2], [2.4, -1.4], [-4, -1]], 3.2, 0.5);
  w.slab("gunLight", [[7.5, 0.2], [14.6, 0.4], [14, -2.2], [8, -2.2]], 2.6, 0.4);
  w.slab("gunBlack", [[-4.4, -0.6], [2, -0.6], [0.8, -5], [-0.6, -11.4], [-7.4, -11.4], [-6.4, -5]], 3, 0.7);
  w.slab("gunAccent", [[-7.8, -11.2], [0, -11.2], [0.2, -12.6], [-7.8, -12.6]], 3.3, 0.35);
  w.slab("gunDark", [[1.6, -0.8], [8.4, -0.8], [7.6, -4.8], [2.2, -4.8]], 1.2, 0.2, {}, [[[2.8, -1.5], [7.2, -1.5], [6.7, -4], [3.2, -4]]]);
  w.tube("gunBlack", 15, 3, 4.9, 1, 10);
  w.slab("gunAccent", box(13.6, 15, 6.8, 8), 0.8, 0.12, { outline: 1.3 });
  for (const x of [-0.95, 0.95]) { w.slab("gunBlack", box(-3.8, -2.4, 6.8, 8), 0.9, 0.12, { outline: 1.3 }, [], x); }
  return w.finish();
}

function knife(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("steel", [[3, -1.6], [3, 1.7], [22, 1.9], [27.5, -0.6], [24, -1.9]], 0.9, 0.3);
  w.slab("gunDark", [[5, 0.4], [18, 0.5], [17, 1.2], [5, 1.1]], 1, 0.05, { outline: 0, crease: 0.9 });
  w.slab("gunYellow", [[1.4, -3], [3.2, -2.7], [3.2, 2.8], [1.4, 2.5]], 2.6, 0.3);
  w.slab("gunBlack", [[1.6, 1.5], [1.6, -1.6], [-5, -2], [-11, -1.7], [-11, 1.4], [-5, 1.1]], 2.2, 0.6);
  for (let f = -9; f < 0; f += 2.4) { w.slab("gunAccent", [[f, -2], [f + 0.9, -2], [f + 1.4, 1.6], [f + 0.5, 1.6]], 2.5, 0.15, { outline: 0.9, crease: 0 }); }
  return w.slab("gunYellow", [[-11, -2], [-13, -1.6], [-13, 1.3], [-11, 1.7]], 2.6, 0.4).finish();
}

/** The body is an egg, so it reads at a glance as something that is not a gun. */
export function grenadeModel(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.add(new THREE.SphereGeometry(4.6, 22, 16).scale(1, 1.18, 1), "grenade", { crease: 0 });
  w.add(new THREE.CylinderGeometry(4.75, 4.75, 1.5, 22).toNonIndexed(), "gunYellow", { outline: 1.2, crease: 0 });
  w.add(new THREE.CylinderGeometry(1.7, 2.1, 2.4, 10).toNonIndexed().translate(0, 6, 0), "gunDark");
  w.slab("steel", [[-0.8, 7.6], [1.6, 7.6], [5.2, 4.6], [5.9, 0], [5, 0], [4.3, 4], [1.2, 6.6], [-0.8, 6.6]], 1.5, 0.2);
  return w.add(new THREE.TorusGeometry(1.5, 0.28, 6, 14).translate(-2.6, 6.4, 0), "gunAccent", { outline: 1.3, crease: 0 }).finish();
}

/** Where the barrel ends, in metres from the weapon's origin. */
export const MUZZLE: Record<number, THREE.Vector3> = {
  [Slot.RIFLE]: new THREE.Vector3(0, 0.032, -0.64),
  [Slot.PISTOL]: new THREE.Vector3(0, 0.049, -0.19),
};

export interface Weapon { root: THREE.Group; magazine: THREE.Group | null; }

export function createWeapon(slot: number, ink = 1): Weapon {
  const root = new THREE.Group();
  const magazine = slot === Slot.RIFLE ? rifleMagazine(ink) : null;
  if (magazine) { root.add(magazine); }
  root.add(slot === Slot.RIFLE ? rifleBody(ink) : slot === Slot.PISTOL ? pistolBody(ink) : slot === Slot.MELEE ? knife(ink) : grenadeModel(ink));
  return { root, magazine };
}
