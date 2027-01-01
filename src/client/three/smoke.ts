import * as THREE from "three";
import { SMOKE_LIFT, SMOKE_RADIUS } from "../../shared/grenade.ts";
import type { Vec3 } from "../../shared/vec.ts";
import { InkBatch } from "./InkBatch.ts";
import { seededRandom } from "./noise.ts";
import { toonMaterial } from "./toon.ts";

const PUFFS = 26;
const PUFF_SIZE = 1.15;
const GROW_SECONDS = 0.35;
const CLEAR_SECONDS = 0.6;

/** One solid cartoon cloud. Both sides are drawn, so someone standing inside sees only smoke. */
function buildCloud(): THREE.Group {
  const random = seededRandom(21);
  const material = toonMaterial("white", { brush: 0.16, brushScale: 1.3, lift: 0.5 });
  material.side = THREE.DoubleSide;
  const batch = new InkBatch(7, "#5d6784");
  const puff = (x: number, y: number, z: number, size: number) =>
    batch.add(new THREE.IcosahedronGeometry(size, 3).translate(x, y, z), material, { outline: 2.6, shadow: false });
  puff(0, 0, 0, SMOKE_RADIUS * 0.8);
  for (let i = 0; i < PUFFS; i++) {
    // Spread evenly over a sphere, then flattened a little at the bottom.
    const up = 1 - (2 * (i + 0.5)) / PUFFS;
    const turn = i * 2.39996;
    const out = Math.sqrt(1 - up * up);
    const size = PUFF_SIZE * (0.75 + random() * 0.5);
    const reach = SMOKE_RADIUS - size * 0.75;
    puff(Math.cos(turn) * out * reach, Math.max(up * reach, -SMOKE_LIFT), Math.sin(turn) * out * reach, size);
  }
  return batch.build();
}

interface Cloud { object: THREE.Group; size: number; turn: number; }

/** Clouds left by smoke grenades. They puff up, drift slowly, and shrink once the game drops them. */
export class Smokes {
  private readonly clouds = new Map<string, Cloud>();
  private readonly model = buildCloud();

  constructor(private readonly scene: THREE.Scene) {}

  update(dt: number, wanted: readonly (Vec3 & { id: string })[]): void {
    for (const { id, x, y, z } of wanted) {
      if (this.clouds.has(id)) { continue; }
      const object = this.model.clone();
      object.position.set(x, y + SMOKE_LIFT, z);
      this.scene.add(object);
      this.clouds.set(id, { object, size: 0, turn: Number(id) || 0 });
    }
    for (const [id, cloud] of this.clouds) {
      const present = wanted.some((w) => w.id === id);
      cloud.size = present ? Math.min(1, cloud.size + dt / GROW_SECONDS) : cloud.size - dt / CLEAR_SECONDS;
      if (cloud.size <= 0 && !present) { this.scene.remove(cloud.object); this.clouds.delete(id); continue; }
      cloud.turn += dt * 0.12;
      cloud.object.rotation.y = cloud.turn;
      cloud.object.scale.setScalar(Math.max(0.01, 1 - (1 - cloud.size) ** 3));
    }
  }
}
