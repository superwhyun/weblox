import * as THREE from "three";
import { extrude, polygon } from "./geometry.ts";
import { InkBatch, type InkOptions } from "./InkBatch.ts";
import { INK, type RampName } from "./palette.ts";
import type { SkinKey } from "../../shared/skins.ts";
import { skinMaterial } from "./skins.ts";
import { toonMaterial } from "./toon.ts";

/**
 * Weapons are modelled in centimetres: f runs forward along the barrel, y runs up.
 * Most parts are side profiles cut from a slab with chamfered edges.
 */
export type Point = readonly [number, number];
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

/** Repaints a finished weapon, or gives it back its normal look. Only for copies, because it changes the meshes. */
export function applySkin(weapon: THREE.Object3D, arm: number, skin: SkinKey | null): void {
  const paints = new Map<THREE.Material, RampName>([...materials].map(([name, material]) => [material, name]));
  weapon.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) { return; }
    const name = (part.userData.paint ??= paints.get(part.material)) as RampName | undefined;
    if (name) { part.material = skin ? skinMaterial(skin, arm, name) : weaponMaterial(name); }
  });
}

/** Builds one weapon part by part. `ink` scales every line, since the opponent's gun is seen from afar. */
export class Workbench {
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

export const box = (f0: number, f1: number, y0: number, y1: number): Point[] => [[f0, y0], [f1, y0], [f1, y1], [f0, y1]];
