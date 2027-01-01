import * as THREE from "three";
import { HEAD_SIZE, STAND_HEIGHT } from "../../shared/constants.ts";
import { Slot } from "../../shared/weapons.ts";
import { PALETTE } from "./palette.ts";

function part(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

const group = (...parts: THREE.Object3D[]): THREE.Group => new THREE.Group().add(...parts);

/** One simple model per weapon slot, with the muzzle pointing along -Z. */
export function createWeapon(slot: number): THREE.Group {
  switch (slot) {
    case Slot.RIFLE:
      return group(
        part(0.07, 0.1, 0.5, PALETTE.ink), part(0.045, 0.045, 0.3, PALETTE.steel, 0, 0.01, -0.38),
        part(0.05, 0.18, 0.08, PALETTE.sun, 0, -0.13, -0.06), part(0.05, 0.13, 0.06, PALETTE.ink, 0, -0.1, 0.15),
        part(0.06, 0.1, 0.18, PALETTE.steel, 0, -0.02, 0.32), part(0.03, 0.04, 0.08, PALETTE.sun, 0, 0.07, -0.05),
      );
    case Slot.PISTOL:
      return group(
        part(0.055, 0.07, 0.28, PALETTE.steel), part(0.05, 0.15, 0.07, PALETTE.ink, 0, -0.1, 0.09),
        part(0.02, 0.02, 0.03, PALETTE.sun, 0, 0.045, -0.12),
      );
    case Slot.MELEE:
      return group(
        part(0.02, 0.055, 0.32, PALETTE.cream, 0, 0, -0.2), part(0.05, 0.09, 0.03, PALETTE.sun, 0, 0, -0.03),
        part(0.035, 0.05, 0.14, PALETTE.ink, 0, 0, 0.06),
      );
    default:
      return group(
        part(0.13, 0.15, 0.13, PALETTE.tealDark), part(0.06, 0.05, 0.06, PALETTE.steel, 0, 0.1, 0),
        part(0.025, 0.11, 0.04, PALETTE.sun, 0.05, 0.07, 0),
      );
  }
}

export const weaponSet = (): THREE.Group[] => [0, 1, 2, 3].map(createWeapon);

/** Blocky opponent. Its head and body line up with the hit boxes the server uses. */
export class Avatar {
  readonly root = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly head: THREE.Group;
  private readonly arms = new THREE.Group();
  private readonly legs: [THREE.Mesh, THREE.Mesh];
  private readonly weapons = weaponSet();
  private stride = 0;
  private fall = 0;

  constructor(color: number, dark: number) {
    const torso = part(0.56, 0.65, 0.32, color, 0, 0.325, 0);
    const pack = part(0.36, 0.4, 0.14, dark, 0, 0.36, 0.22);
    this.head = group(
      part(0.45, HEAD_SIZE, 0.45, PALETTE.skin, 0, HEAD_SIZE / 2, 0),
      part(0.47, 0.14, 0.47, PALETTE.ink, 0, 0.26, -0.01),
      part(0.48, 0.1, 0.48, color, 0, HEAD_SIZE - 0.04, 0),
    );
    this.head.position.y = 0.65;
    this.arms.position.set(0, 0.52, 0);
    this.arms.add(part(0.15, 0.15, 0.55, color, 0.33, -0.06, -0.2), part(0.15, 0.15, 0.5, color, -0.28, -0.08, -0.22));
    for (const w of this.weapons) { w.position.set(0.2, 0, -0.55); w.scale.setScalar(1.4); this.arms.add(w); }
    this.upper.add(torso, pack, this.head, this.arms);
    this.legs = [this.leg(dark, -0.15), this.leg(dark, 0.15)];
    this.root.add(this.upper, ...this.legs);
  }

  private leg(color: number, x: number): THREE.Mesh {
    const mesh = part(0.22, 0.7, 0.24, color, x, 0.7, 0);
    mesh.geometry.translate(0, -0.35, 0);
    return mesh;
  }

  update(dt: number, p: {
    x: number; y: number; z: number; yaw: number; pitch: number; height: number;
    speed: number; grounded: boolean; sliding: boolean; slot: number; alive: boolean;
  }): void {
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.y = p.yaw;
    const hips = Math.max(0.06, p.height - (STAND_HEIGHT - 0.7));
    this.upper.position.y = hips;
    this.head.rotation.x = p.pitch * 0.7;
    this.arms.rotation.x = p.pitch;
    this.weapons.forEach((w, i) => { w.visible = i === p.slot; });

    this.stride += p.speed * dt * 1.7;
    const swing = p.grounded ? Math.sin(this.stride) * Math.min(1, p.speed / 5) * 0.8 : 0.45;
    const low = p.height < STAND_HEIGHT - 0.2;
    this.legs.forEach((leg, i) => {
      leg.position.y = Math.max(0.14, hips);
      leg.rotation.x = low ? (p.sliding ? 1.5 : 1.3 - i * 0.25) : i === 0 ? swing : -swing;
    });

    this.fall = p.alive ? 0 : Math.min(1, this.fall + dt * 3.5);
    this.root.rotation.x = this.fall * 1.5;
  }
}
