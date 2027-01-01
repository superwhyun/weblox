import * as THREE from "three";
import { Slot, WEAPONS } from "../../shared/weapons.ts";
import type { HeldWeapon } from "../view.ts";
import { createFlash } from "./flash.ts";
import { gripHand, supportHand } from "./hands.ts";
import { addSun } from "./light.ts";
import { createWeapon, MUZZLE, type Weapon } from "./weapons.ts";

interface Rig { root: THREE.Group; weapon: Weapon; left: THREE.Group | null; rest: THREE.Vector3; tilt: THREE.Euler; }

const at = (group: THREE.Group, x: number, y: number, z: number): THREE.Group => { group.position.set(x, y, z); return group; };

function createRig(slot: number): Rig {
  const weapon = createWeapon(slot);
  const root = new THREE.Group().add(weapon.root);
  const rig = (left: THREE.Group | null, right: THREE.Group, rest: THREE.Vector3, tilt: THREE.Euler): Rig => {
    root.add(right);
    if (left) { root.add(left); }
    return { root, weapon, left, rest, tilt };
  };
  switch (slot) {
    case Slot.RIFLE:
      return rig(supportHand(34), at(gripHand(), 0, 0, 0.03), new THREE.Vector3(0.225, -0.235, -0.47), new THREE.Euler(0.1, 0.2, -0.03));
    case Slot.PISTOL: {
      const left = at(supportHand(0), 0.012, -0.045, 0.02);
      left.rotation.set(-0.5, 0, 0.1);
      return rig(left, at(gripHand(), 0, 0.01, 0.02), new THREE.Vector3(0.16, -0.155, -0.5), new THREE.Euler(0.05, 0.1, 0));
    }
    case Slot.MELEE: {
      // The fist is built around an upright bar, so lean it to fit a handle that points forward and up.
      weapon.root.position.set(0, -0.06, 0);
      weapon.root.rotation.set(1.05, 0, 0);
      return rig(null, at(gripHand({ elbow: [16, -36, 30] }), 0, 0, 0), new THREE.Vector3(0.19, -0.1, -0.48), new THREE.Euler(-0.35, 0.3, 0.2));
    }
    default:
      weapon.root.position.set(-0.005, -0.035, -0.02);
      return rig(null, at(gripHand({ elbow: [16, -36, 30] }), 0.018, 0, 0.01), new THREE.Vector3(0.19, -0.115, -0.46), new THREE.Euler(0, 0.15, 0.05));
  }
}

/** First-person weapon and hands, drawn in their own pass so that they never poke into walls. */
export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(54, 1, 0.01, 10);
  private readonly holder = new THREE.Group();
  private readonly rigs = [0, 1, 2, 3].map(createRig);
  private readonly flash = createFlash(0.1);
  private slot = -1;
  private kick = 0;
  private draw = 0;
  private swing = 0;
  private bob = 0;
  private flashLeft = 0;
  private readonly sway = new THREE.Vector2();

  constructor() {
    addSun(this.scene, null);
    this.holder.add(...this.rigs.map((r) => r.root), this.flash);
    this.scene.add(this.holder);
  }

  fire(slot: number): void {
    if (WEAPONS[slot]!.kind !== "gun") { this.swing = 1; return; }
    this.kick = 1;
    this.flashLeft = 0.045;
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    this.flash.scale.setScalar((slot === Slot.PISTOL ? 0.75 : 0.9) + Math.random() * 0.3);
  }

  look(dx: number, dy: number): void {
    this.sway.x = THREE.MathUtils.clamp(this.sway.x + dx * 0.0004, -0.05, 0.05);
    this.sway.y = THREE.MathUtils.clamp(this.sway.y + dy * 0.0004, -0.05, 0.05);
  }

  update(dt: number, p: HeldWeapon): void {
    if (p.slot !== this.slot) { this.slot = p.slot; this.draw = 1; this.swing = 0; this.kick = 0; }
    const ease = (v: number, rate: number) => v * Math.exp(-rate * dt);
    this.kick = ease(this.kick, 16);
    this.draw = ease(this.draw, 14);
    this.swing = ease(this.swing, 9);
    this.sway.multiplyScalar(Math.exp(-9 * dt));
    this.flashLeft -= dt;
    if (p.grounded) { this.bob += p.speed * dt * 1.5; }

    const rig = this.rigs[p.slot]!;
    const walk = Math.min(1, p.speed / 7) * 0.012;
    const dip = Math.sin(Math.PI * p.reloading);
    const strike = p.slot === Slot.MELEE ? this.swing : 0;
    const toss = p.slot === Slot.GRENADE ? this.swing : 0;
    this.holder.position.set(
      rig.rest.x + Math.sin(this.bob) * walk - this.sway.x - strike * 0.26,
      rig.rest.y + Math.abs(Math.cos(this.bob)) * walk + this.sway.y - this.draw * 0.3 - dip * 0.05 + toss * 0.12 + strike * 0.05,
      rig.rest.z + this.kick * 0.05 - strike * 0.12 - toss * 0.16,
    );
    this.holder.rotation.set(
      rig.tilt.x + this.kick * 0.07 + dip * 0.3 - this.draw * 0.6 - toss * 0.5 - strike * 0.3,
      rig.tilt.y + strike * 1.1 + dip * 0.12,
      rig.tilt.z - dip * 0.28 + strike * 0.7,
    );
    this.poseReload(rig, p.reloading);

    this.rigs.forEach((r, i) => { r.root.visible = i === p.slot; });
    // An empty hand leaves the screen once the throw is over.
    rig.weapon.root.visible = !(p.slot === Slot.GRENADE && p.empty);
    if (p.slot === Slot.GRENADE && p.empty) { this.holder.position.y -= 0.4 * (1 - toss); }
    const muzzle = MUZZLE[p.slot];
    this.flash.visible = this.flashLeft > 0 && muzzle !== undefined;
    if (muzzle) { this.flash.position.copy(muzzle); }
  }

  /** The left hand pulls the magazine down and brings it back up. */
  private poseReload(rig: Rig, progress: number): void {
    const smooth = THREE.MathUtils.smoothstep;
    const away = smooth(progress, 0.05, 0.3) - smooth(progress, 0.6, 0.85);
    if (rig.left) {
      rig.left.userData.home ??= rig.left.position.clone();
      const home = rig.left.userData.home as THREE.Vector3;
      rig.left.position.set(home.x - away * 0.02, home.y - away * 0.24, home.z + away * 0.17);
    }
    if (rig.weapon.magazine) { rig.weapon.magazine.position.set(0, -0.3 * away, 0.04 * away); }
  }
}
