import * as THREE from "three";
import { Arm, WEAPONS } from "../../shared/weapons.ts";
import type { HeldWeapon } from "../view.ts";
import type { SkinKey } from "../../shared/skins.ts";
import { createFlash } from "./flash.ts";
import { gripHand, supportHand } from "./hands.ts";
import { addSun } from "./light.ts";
import { createWeapon, MUZZLE, type Weapon } from "./weapons.ts";
import { applySkin } from "./workbench.ts";

const HEAVY: ReadonlySet<number> = new Set([Arm.SHOTGUN, Arm.SNIPER, Arm.LAUNCHER]);
const PUMP_DELAY = 0.05;
const PUMP_SECONDS = 0.22;
const PUMP_TRAVEL = 0.09;

/** Where a gun sits while its sight is at the eye: in the middle, pointing straight ahead, below the reticle. */
const AIMED = new THREE.Vector3(0, -0.27, -0.5);
const AIM_AT = new THREE.Vector3();

interface Rig { root: THREE.Group; weapon: Weapon; left: THREE.Group | null; rest: THREE.Vector3; tilt: THREE.Euler; }

const at = (group: THREE.Group, x: number, y: number, z: number): THREE.Group => { group.position.set(x, y, z); return group; };

/** Hands are built once, and each weapon gets a copy. The support hand is made for a grip at the origin. */
const support = supportHand(0);
const trigger = gripHand();
const fist = gripHand({ elbow: [16, -36, 30] });
/** Left hand on a bar `forward` metres ahead of the grip. */
const holdBar = (forward: number, x = 0, y = 0): THREE.Group => at(support.clone(), x, y, -forward);

function createRig(arm: number): Rig {
  const weapon = createWeapon(arm);
  const root = new THREE.Group().add(weapon.root);
  const rig = (left: THREE.Group | null, right: THREE.Group, rest: THREE.Vector3, tilt: THREE.Euler): Rig => {
    root.add(right);
    if (left) { root.add(left); }
    return { root, weapon, left, rest, tilt };
  };
  switch (arm) {
    case Arm.RIFLE:
      return rig(holdBar(0.34), at(trigger.clone(), 0, 0, 0.03), new THREE.Vector3(0.225, -0.235, -0.47), new THREE.Euler(0.1, 0.2, -0.03));
    case Arm.PISTOL: {
      const left = holdBar(-0.02, 0.012, -0.045);
      left.rotation.set(-0.5, 0, 0.1);
      return rig(left, at(trigger.clone(), 0, 0.01, 0.02), new THREE.Vector3(0.16, -0.155, -0.5), new THREE.Euler(0.05, 0.1, 0));
    }
    case Arm.SHOTGUN:
      return rig(holdBar(0.33, 0, -0.012), at(trigger.clone(), 0, 0.01, 0.03), new THREE.Vector3(0.225, -0.23, -0.47), new THREE.Euler(0.1, 0.2, -0.03));
    case Arm.SNIPER:
      return rig(holdBar(0.34, 0, -0.01), at(trigger.clone(), 0, 0.01, 0.03), new THREE.Vector3(0.23, -0.255, -0.47), new THREE.Euler(0.1, 0.2, -0.03));
    case Arm.LAUNCHER: {
      const left = at(trigger.clone(), -0.005, 0.02, -0.235);
      left.scale.x = -1;
      return rig(left, at(trigger.clone(), 0, 0.01, 0.03), new THREE.Vector3(0.24, -0.225, -0.5), new THREE.Euler(0.08, 0.16, -0.04));
    }
    case Arm.SMG: {
      const left = at(trigger.clone(), 0, 0.02, -0.155);
      left.scale.x = -1;
      return rig(left, at(trigger.clone(), 0, 0.01, 0.03), new THREE.Vector3(0.2, -0.185, -0.48), new THREE.Euler(0.06, 0.14, -0.02));
    }
    case Arm.HAMMER:
      weapon.root.scale.setScalar(0.85);
      weapon.root.position.set(0, -0.06, 0);
      weapon.root.rotation.set(1.15, 0, 0);
      return rig(null, at(fist.clone(), 0, 0, 0), new THREE.Vector3(0.26, -0.27, -0.58), new THREE.Euler(-0.1, 0.25, 0.05));
    case Arm.MEDKIT:
      // Held across, so that the cross faces the player.
      weapon.root.rotation.set(0, Math.PI / 2, 0);
      weapon.root.position.set(-0.06, 0.02, -0.03);
      return rig(null, at(fist.clone(), 0.045, 0.045, 0.01), new THREE.Vector3(0.2, -0.17, -0.48), new THREE.Euler(0.1, 0.1, 0.05));
    case Arm.SHIELD:
      // Low enough to leave the crosshair clear.
      weapon.root.scale.setScalar(0.62);
      return rig(null, at(fist.clone(), 0, 0.02, 0.02), new THREE.Vector3(-0.02, -0.385, -0.5), new THREE.Euler(-0.08, 0.06, 0));
    case Arm.KATANA:
      weapon.root.position.set(0, -0.06, 0);
      weapon.root.rotation.set(1, 0, 0);
      return rig(null, at(fist.clone(), 0, 0, 0), new THREE.Vector3(0.22, -0.16, -0.54), new THREE.Euler(-0.25, 0.25, 0.14));
    case Arm.KNIFE: {
      // The fist is built around an upright bar, so lean it to fit a handle that points forward and up.
      weapon.root.position.set(0, -0.06, 0);
      weapon.root.rotation.set(1.05, 0, 0);
      return rig(null, at(fist.clone(), 0, 0, 0), new THREE.Vector3(0.19, -0.1, -0.48), new THREE.Euler(-0.35, 0.3, 0.2));
    }
    default:
      weapon.root.position.set(-0.005, -0.035, -0.02);
      return rig(null, at(fist.clone(), 0.018, 0, 0.01), new THREE.Vector3(0.19, -0.115, -0.46), new THREE.Euler(0, 0.15, 0.05));
  }
}

/** First-person weapon and hands, drawn in their own pass so that they never poke into walls. */
export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(54, 1, 0.01, 10);
  private readonly holder = new THREE.Group();
  private readonly rigs = WEAPONS.map((_, arm) => createRig(arm));
  private readonly flash = createFlash(0.1);
  private readonly skins: (SkinKey | null)[] = WEAPONS.map(() => null);
  private arm = -1;
  private kick = 0;
  private draw = 0;
  private swing = 0;
  private stabbing = false;
  /** Seconds since the last shot, which drives the pump of the shotgun. */
  private sinceShot = 1;
  /** How far the shield is down, from 0 to 1, and how hard it was just hit. */
  private lowered = 0;
  private shock = 0;
  private bob = 0;
  private flashLeft = 0;
  private readonly sway = new THREE.Vector2();

  constructor() {
    addSun(this.scene, null);
    this.holder.add(...this.rigs.map((r) => r.root), this.flash);
    this.scene.add(this.holder);
  }

  fire(arm: number, stab = false): void {
    this.stabbing = stab;
    // A quick key swaps and strikes at once, so the swap must not cancel the swing.
    if (arm !== this.arm) { this.arm = arm; this.sinceShot = 1; this.draw = 0; this.kick = 0; }
    if (!MUZZLE[arm]) { this.swing = 1; return; }
    this.kick = HEAVY.has(arm) ? 2.2 : 1;
    this.sinceShot = 0;
    this.flashLeft = 0.045;
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    this.flash.scale.setScalar((HEAVY.has(arm) ? 1.5 : arm === Arm.PISTOL || arm === Arm.SMG ? 0.75 : 0.9) + Math.random() * 0.3);
  }

  jolt(): void { this.shock = 1; }

  look(dx: number, dy: number): void {
    this.sway.x = THREE.MathUtils.clamp(this.sway.x + dx * 0.0004, -0.05, 0.05);
    this.sway.y = THREE.MathUtils.clamp(this.sway.y + dy * 0.0004, -0.05, 0.05);
  }

  update(dt: number, p: HeldWeapon): void {
    if (p.arm !== this.arm) { this.arm = p.arm; this.sinceShot = 1; this.draw = 1; this.swing = 0; this.kick = 0; }
    const ease = (v: number, rate: number) => v * Math.exp(-rate * dt);
    this.kick = ease(this.kick, 16);
    this.draw = ease(this.draw, 14);
    this.swing = ease(this.swing, 9);
    this.shock = ease(this.shock, 14);
    this.lowered += ((p.arm === Arm.SHIELD && !p.raised ? 1 : 0) - this.lowered) * (1 - Math.exp(-16 * dt));
    this.sway.multiplyScalar(Math.exp(-9 * dt));
    this.flashLeft -= dt;
    this.sinceShot += dt;
    if (p.grounded) { this.bob += p.speed * dt * 1.5; }

    const rig = this.rigs[p.arm]!;
    if (this.skins[p.arm] !== p.skin) { this.skins[p.arm] = p.skin; applySkin(rig.weapon.root, p.arm, p.skin); }
    const walk = Math.min(1, p.speed / 7) * 0.012;
    const dip = Math.sin(Math.PI * p.reloading);
    // Brings the kit to the middle and rubs it in.
    const mend = Math.min(1, p.healing * 8);
    const strike = !this.stabbing && (p.arm === Arm.KNIFE || p.arm === Arm.KATANA) ? this.swing : 0;
    const stab = this.stabbing && p.arm === Arm.KNIFE ? this.swing : 0;
    const smash = p.arm === Arm.HAMMER ? this.swing : 0;
    const thrown = ["grenade", "heal"].includes(WEAPONS[p.arm]!.kind);
    const toss = thrown ? this.swing : 0;
    const ready = Math.min(1, p.cooking * 20);
    this.holder.position.set(
      rig.rest.x + Math.sin(this.bob) * walk - this.sway.x - mend * 0.16 - stab * 0.15 - strike * 0.26 - smash * 0.14,
      rig.rest.y + Math.abs(Math.cos(this.bob)) * walk + this.sway.y - this.draw * 0.3 - dip * 0.05 - mend * (0.01 + 0.012 * Math.sin(p.healing * 60)) + toss * 0.12 + ready * (0.05 + 0.004 * Math.sin(p.cooking * 160)) + strike * 0.05 + smash * 0.06,
      rig.rest.z + this.kick * 0.05 - stab * 0.2 - strike * 0.12 - toss * 0.16 + ready * 0.06 - smash * 0.1,
    );
    this.holder.rotation.set(
      rig.tilt.x + this.kick * 0.07 + dip * 0.3 - this.draw * 0.6 - toss * 0.5 - stab * 0.75 - strike * 0.3 - smash * 1.25,
      rig.tilt.y + strike * 1.1 + dip * 0.12,
      rig.tilt.z - dip * 0.28 + strike * 0.7,
    );
    if (p.arm === Arm.SHIELD) {
      this.holder.position.y -= this.lowered * (p.empty ? 0.5 : 0.16);
      this.holder.position.z += this.shock * 0.07;
      this.holder.rotation.x += this.shock * 0.12;
    }
    if (p.aim > 0) {
      const aim = THREE.MathUtils.smoothstep(p.aim, 0, 1);
      this.holder.position.lerp(AIM_AT.copy(AIMED).setZ(AIMED.z + this.kick * 0.05), aim);
      this.holder.rotation.set(this.holder.rotation.x * (1 - aim) + this.kick * 0.05 * aim, this.holder.rotation.y * (1 - aim), this.holder.rotation.z * (1 - aim));
    }
    this.poseReload(rig, p);

    this.rigs.forEach((r, i) => { r.root.visible = i === p.arm; });
    // An empty hand leaves the screen once the throw is over.
    rig.weapon.root.visible = !(thrown && p.empty);
    if (thrown && p.empty) { this.holder.position.y -= 0.4 * (1 - toss); }
    const muzzle = MUZZLE[p.arm];
    this.flash.visible = this.flashLeft > 0 && muzzle !== undefined;
    if (muzzle) { this.flash.position.copy(muzzle); }
  }

  /** The left hand pulls the magazine down and brings it back up. */
  private poseReload(rig: Rig, { arm, reloading: progress }: HeldWeapon): void {
    const smooth = THREE.MathUtils.smoothstep;
    const pump = rig.weapon.slide ? Math.sin(Math.PI * THREE.MathUtils.clamp((this.sinceShot - PUMP_DELAY) / PUMP_SECONDS, 0, 1)) * PUMP_TRAVEL : 0;
    rig.weapon.slide?.position.setZ(pump);
    const away = smooth(progress, 0.05, 0.3) - smooth(progress, 0.6, 0.85);
    if (rig.left) {
      rig.left.userData.home ??= rig.left.position.clone();
      const home = rig.left.userData.home as THREE.Vector3;
      rig.left.position.set(home.x - away * 0.02, home.y - away * 0.24, home.z + away * 0.17 + pump);
    }
    // A fired rocket is gone until the hand brings the next one.
    if (arm === Arm.LAUNCHER) { rig.weapon.magazine!.visible = progress === 0 || progress > 0.45; }
    if (rig.weapon.magazine) { rig.weapon.magazine.position.set(0, -0.3 * away, 0.04 * away); }
  }
}
