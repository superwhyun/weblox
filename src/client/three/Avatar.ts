import * as THREE from "three";
import { CROUCH_HEIGHT, STAND_HEIGHT } from "../../shared/constants.ts";
import { ARMORS } from "../../shared/armor.ts";
import { Arm, WEAPONS } from "../../shared/weapons.ts";
import type { SkinKey } from "../../shared/skins.ts";
import type { PlayerPose } from "../view.ts";
import { ANKLE, armorPlates, fighterParts, FOREARM, HIP_HEIGHT, NECK, SHIN, SHOULDER, THIGH, UPPER_ARM } from "./fighterParts.ts";
import { createFlash } from "./flash.ts";
import { createWeapon, MUZZLE } from "./weapons.ts";
import { applySkin } from "./workbench.ts";

const LOW_HIP = HIP_HEIGHT - (STAND_HEIGHT - CROUCH_HEIGHT);
/** Small weapons are drawn a little larger than life, so that they can be told apart from afar. */
const WEAPON_SCALE: Record<number, number> = {
  [Arm.RIFLE]: 0.85, [Arm.PISTOL]: 1.05, [Arm.KNIFE]: 1.15, [Arm.GRENADE]: 1.3, [Arm.SHOTGUN]: 0.9, [Arm.SNIPER]: 0.85,
  [Arm.LAUNCHER]: 0.95, [Arm.SMG]: 1, [Arm.HAMMER]: 1.15, [Arm.SMOKE]: 1.3, [Arm.KATANA]: 1.05, [Arm.MEDKIT]: 1.2, [Arm.SHIELD]: 1,
};
const DISTANT_INK = 0.5;
const STRIDE = 0.4;
const LIFT = 0.24;
/** Distance covered per radian of the walk cycle. */
const METRES_PER_RADIAN = 0.42;

interface Hold { weapon: THREE.Vector3; turn: THREE.Euler; right: THREE.Vector3; left: THREE.Vector3; }
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Weapon and hand positions in front of the chest, measured from the middle of the shoulders. */
const HOLDS: Record<number, Hold> = {
  [Arm.RIFLE]: { weapon: v(0.08, -0.06, -0.2), turn: new THREE.Euler(), right: v(0.09, -0.13, -0.19), left: v(0.05, -0.1, -0.46) },
  [Arm.PISTOL]: { weapon: v(0.04, 0, -0.45), turn: new THREE.Euler(), right: v(0.05, -0.05, -0.43), left: v(0.01, -0.09, -0.42) },
  [Arm.KNIFE]: { weapon: v(0.26, -0.1, -0.36), turn: new THREE.Euler(0.7, 0.2, 0), right: v(0.26, -0.13, -0.32), left: v(-0.24, -0.24, -0.24) },
  [Arm.GRENADE]: { weapon: v(0.28, 0.02, -0.34), turn: new THREE.Euler(), right: v(0.29, -0.03, -0.31), left: v(-0.24, -0.2, -0.3) },
  [Arm.SHOTGUN]: { weapon: v(0.09, -0.08, -0.2), turn: new THREE.Euler(), right: v(0.1, -0.15, -0.19), left: v(0.06, -0.1, -0.48) },
  [Arm.SNIPER]: { weapon: v(0.08, -0.06, -0.2), turn: new THREE.Euler(), right: v(0.09, -0.13, -0.19), left: v(0.04, -0.09, -0.48) },
  [Arm.LAUNCHER]: { weapon: v(0.27, 0.04, -0.16), turn: new THREE.Euler(), right: v(0.28, -0.04, -0.15), left: v(0.24, -0.02, -0.38) },
  [Arm.SMG]: { weapon: v(0.1, -0.06, -0.3), turn: new THREE.Euler(), right: v(0.11, -0.13, -0.28), left: v(0.07, -0.12, -0.46) },
  [Arm.HAMMER]: { weapon: v(0.26, -0.12, -0.36), turn: new THREE.Euler(1, 0.15, 0), right: v(0.26, -0.14, -0.33), left: v(-0.24, -0.24, -0.24) },
  [Arm.KATANA]: { weapon: v(0.26, -0.12, -0.36), turn: new THREE.Euler(0.8, 0.2, 0), right: v(0.26, -0.14, -0.33), left: v(-0.24, -0.24, -0.24) },
  [Arm.MEDKIT]: { weapon: v(0.05, -0.16, -0.36), turn: new THREE.Euler(0.3, 0, 0), right: v(0.15, -0.16, -0.34), left: v(-0.08, -0.17, -0.34) },
  [Arm.SHIELD]: { weapon: v(0.02, -0.2, -0.34), turn: new THREE.Euler(), right: v(0.04, -0.22, -0.32), left: v(-0.1, -0.26, -0.34) },
  [Arm.SMOKE]: { weapon: v(0.28, 0.02, -0.34), turn: new THREE.Euler(), right: v(0.29, -0.03, -0.31), left: v(-0.24, -0.2, -0.3) },
};

/** A shield that does not cover its bearer hangs at the side, so that the opponent can tell. */
const LOWERED: Hold = { weapon: v(0.34, -0.42, -0.2), turn: new THREE.Euler(0.5, -0.9, 0), right: v(0.34, -0.42, -0.18), left: v(-0.24, -0.3, -0.24) };

interface Limb { upper: THREE.Group; lower: THREE.Group; end: THREE.Group | null; }

const SIDEWAYS = v(1, 0, 0);
const basis = new THREE.Matrix4();
const [down, across, back, joint, pole] = [v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), v(0, 0, 0)];

/** Points a limb piece, which hangs along -Y, from one joint to the next. */
function aim(part: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  down.subVectors(from, to).normalize();
  across.copy(SIDEWAYS).addScaledVector(down, -SIDEWAYS.dot(down)).normalize();
  back.crossVectors(across, down);
  part.position.copy(from);
  part.quaternion.setFromRotationMatrix(basis.makeBasis(across, down, back));
}

/** Bends a two-bone limb so that its end reaches `target`, with the joint pushed towards `bend`. */
function reach(limb: Limb, root: THREE.Vector3, target: THREE.Vector3, upper: number, lower: number, bend: THREE.Vector3): void {
  const offset = pole.subVectors(target, root);
  const distance = Math.min(offset.length(), upper + lower - 0.002);
  const direction = offset.normalize();
  const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along));
  const side = bend.clone().addScaledVector(direction, -bend.dot(direction)).normalize();
  joint.copy(root).addScaledVector(direction, along).addScaledVector(side, out);
  const end = root.clone().addScaledVector(direction, distance);
  aim(limb.upper, root, joint);
  aim(limb.lower, joint, end);
  limb.end?.position.copy(end);
}

/** The opponent. Poses are computed every frame from how the player is moving, so no animation files are needed. */
export class Avatar {
  readonly root = new THREE.Group();
  private readonly figure = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly arms = new THREE.Group();
  private readonly legs: [Limb, Limb];
  private readonly hands: [Limb, Limb];
  private readonly weapons = WEAPONS.map((_, arm) => createWeapon(arm, DISTANT_INK).root);
  private readonly skins: (SkinKey | null)[] = WEAPONS.map(() => null);
  private readonly armor = ARMORS.map((_, armor) => armorPlates(armor));
  private readonly flash = createFlash(0.17, 77);
  private readonly feet = [v(-0.13, 0, 0), v(0.13, 0, 0)] as const;
  private stride = 0;
  private hip = HIP_HEIGHT;
  private slide = 0;
  private air = 0;
  private fall = 0;
  private flashLeft = 0;
  private strike = 0;

  constructor() {
    const parts = fighterParts();
    this.legs = [0, 1].map(() => ({ upper: parts.thigh.clone(), lower: parts.shin.clone(), end: parts.boot.clone() })) as [Limb, Limb];
    this.hands = [0, 1].map(() => ({ upper: parts.upperArm.clone(), lower: parts.forearm.clone(), end: null })) as [Limb, Limb];
    for (const l of this.legs) { this.figure.add(l.upper, l.lower, l.end!); }
    this.head.add(parts.head.clone());
    this.head.position.y = NECK;
    this.arms.position.y = SHOULDER.y;
    for (const h of this.hands) { this.arms.add(h.upper, h.lower); }
    this.weapons.forEach((w, arm) => {
      const hold = HOLDS[arm]!;
      w.position.copy(hold.weapon);
      w.rotation.copy(hold.turn);
      w.scale.setScalar(WEAPON_SCALE[arm]!);
      this.arms.add(w);
    });
    this.arms.add(this.flash);
    this.torso.add(parts.body.clone(), this.head, this.arms);
    for (const plates of this.armor) { if (plates) { this.torso.add(plates); } }
    this.figure.add(this.torso);
    this.root.add(this.figure);
  }

  /** Muzzle flash or knife swing, when this player attacks. */
  attack(arm: number): void {
    if (MUZZLE[arm]) { this.flashLeft = 0.05; } else { this.strike = 1; }
  }

  update(dt: number, p: PlayerPose, camera: THREE.Camera): void {
    const ease = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.y = p.yaw;
    this.armor.forEach((plates, i) => { if (plates) { plates.visible = i === p.armor; } });

    const low = (STAND_HEIGHT - p.height) / (STAND_HEIGHT - CROUCH_HEIGHT);
    const speed = Math.hypot(p.forward, p.right);
    const pace = Math.min(1, speed / 6);
    this.slide = ease(this.slide, p.sliding ? 1 : 0, 16);
    this.air = ease(this.air, p.grounded ? 0 : 1, 14);
    this.stride += (speed * dt) / METRES_PER_RADIAN;
    const bounce = Math.abs(Math.sin(this.stride)) * 0.035 * pace * (1 - this.air) * (1 - low);
    this.hip = ease(this.hip, HIP_HEIGHT + (LOW_HIP - HIP_HEIGHT) * low, 24);
    this.torso.position.y = this.hip - bounce;

    const lean = Math.min(p.forward * 0.018, 0.4) * (1 - this.slide);
    this.torso.rotation.set(-lean + this.slide * 0.22, 0, -p.right * 0.012);
    this.head.rotation.set(p.pitch * 0.7 + lean - this.slide * 0.22, 0, 0);
    this.poseLegs(p, pace, speed);
    this.poseArms(dt, p);

    this.fall = p.alive ? 0 : Math.min(1, this.fall + dt * 2.8);
    const drop = 1 - (1 - this.fall) ** 2;
    this.figure.rotation.x = drop * 1.45;
    this.figure.position.y = drop * 0.14;
    this.flash.visible = this.flashLeft > 0 && p.alive;
    this.flashLeft -= dt;
    if (this.flash.visible) { this.faceCamera(camera); }
  }

  private poseLegs(p: PlayerPose, pace: number, speed: number): void {
    const [dirX, dirZ] = speed > 0.1 ? [p.right / speed, -p.forward / speed] : [0, 0];
    this.feet.forEach((foot, i) => {
      const side = i === 0 ? -1 : 1;
      const phase = this.stride + (i === 0 ? 0 : Math.PI);
      const swing = Math.sin(phase) * STRIDE * pace;
      const lift = Math.max(0, Math.cos(phase)) * LIFT * pace;
      const walk = { x: side * 0.13 + dirX * swing, y: ANKLE + lift, z: dirZ * swing + (pace < 0.1 ? side * 0.08 : 0) };
      const jump = i === 0 ? { x: -0.15, y: this.hip - 0.46, z: -0.24 } : { x: 0.16, y: this.hip - 0.6, z: 0.3 };
      const slide = i === 0 ? { x: -0.12, y: 0.13, z: -0.72 } : { x: 0.17, y: 0.11, z: -0.4 };
      const mix = (a: number, b: number, c: number) => (a + (b - a) * this.air) * (1 - this.slide) + c * this.slide;
      foot.set(mix(walk.x, jump.x, slide.x), mix(walk.y, jump.y, slide.y), mix(walk.z, jump.z, slide.z));
      const leg = this.legs[i as 0 | 1];
      reach(leg, v(side * 0.11, this.torso.position.y, 0), foot, THIGH, SHIN, v(side * 0.15, 0.35, -1));
      leg.end!.rotation.x = (lift / LIFT) * -0.5 * (1 - this.air) - this.air * 0.55 + this.slide * (i === 0 ? 0.9 : 0.1);
    });
  }

  private poseArms(dt: number, p: PlayerPose): void {
    this.strike *= Math.exp(-9 * dt);
    this.arms.rotation.set(p.pitch * 0.9 - this.torso.rotation.x, this.strike * 0.9, 0);
    if (this.skins[p.arm] !== p.skin) { this.skins[p.arm] = p.skin; applySkin(this.weapons[p.arm]!, p.arm, p.skin); }
    const hold = p.arm === Arm.SHIELD && !p.shielded ? LOWERED : HOLDS[p.arm]!;
    if (p.arm === Arm.SHIELD) {
      const plate = this.weapons[p.arm]!;
      plate.position.copy(hold.weapon);
      plate.rotation.copy(hold.turn);
    }
    const punch = -this.strike * 0.16;
    this.weapons.forEach((w, i) => {
      w.visible = i === p.arm;
      if (w.visible) { w.position.z = hold.weapon.z + punch; }
    });
    reach(this.hands[0], v(-SHOULDER.x, 0, 0), hold.left, UPPER_ARM, FOREARM, v(-0.8, -1, 0.2));
    reach(this.hands[1], v(SHOULDER.x, 0, 0), hold.right.clone().setZ(hold.right.z + punch), UPPER_ARM, FOREARM, v(1, -1, 0.3));
    const muzzle = MUZZLE[p.arm];
    if (muzzle) { this.flash.position.copy(hold.weapon).addScaledVector(muzzle, WEAPON_SCALE[p.arm]!); }
  }

  private faceCamera(camera: THREE.Camera): void {
    this.arms.updateWorldMatrix(true, false);
    const parent = this.arms.getWorldQuaternion(new THREE.Quaternion());
    this.flash.quaternion.copy(parent.invert().multiply(camera.quaternion));
  }
}
