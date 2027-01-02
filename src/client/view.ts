import type { SkinKey } from "../shared/skins.ts";
import type { Vec3 } from "../shared/vec.ts";

/**
 * Everything the game needs from a graphics engine, in plain data only.
 * Supporting another engine means writing one more class that implements GameView.
 *
 * Units are metres and radians. Y is up, and yaw 0 looks along -Z.
 */
export interface CameraPose extends Vec3 {
  yaw: number;
  pitch: number;
  roll: number;
  /** Magnification of a scope. 1 is the normal view. */
  zoom: number;
}

export interface PlayerPose extends Vec3 {
  id: string;
  yaw: number;
  pitch: number;
  height: number;
  /** Speed along and across the direction the player faces, in metres per second. */
  forward: number;
  right: number;
  grounded: boolean;
  sliding: boolean;
  dashing: boolean;
  /** Index into WEAPONS. */
  arm: number;
  skin: SkinKey | null;
  /** Index into ARMORS. */
  armor: number;
  /** Holds a raised shield. */
  shielded: boolean;
  alive: boolean;
}

export interface HeldWeapon {
  arm: number;
  skin: SkinKey | null;
  speed: number;
  grounded: boolean;
  /** Reload progress from 0 to 1, or 0 when not reloading. */
  reloading: number;
  empty: boolean;
  /** For a shield: up and covering the player. */
  raised: boolean;
  /** Share of the fuse that a live grenade in the hand has burnt, or 0. */
  cooking: number;
  /** Progress of a first-aid kit from 0 to 1, or 0 when none is in use. */
  healing: number;
  /** How far the sight is raised to the eye, from 0 to 1. */
  aim: number;
}

/** One complete picture. Objects missing from the lists disappear from the screen. */
export interface Frame {
  camera: CameraPose;
  /** Null hides the first-person weapon. */
  weapon: HeldWeapon | null;
  players: readonly PlayerPose[];
  /** Everything in flight, rockets included. */
  grenades: readonly (Vec3 & { id: string; arm: number; yaw: number; pitch: number })[];
  smokes: readonly (Vec3 & { id: string })[];
}

export type Impact = "wall" | "body" | "head";

export interface GameView {
  drawFrame(dt: number, frame: Frame): void;
  /** Background shown behind the menu before a game starts. */
  drawMenu(seconds: number): void;
  /** Mouse movement, for weapon sway. */
  look(dx: number, dy: number): void;
  /** Plays the local player's attack animation. */
  attack(arm: number, stab?: boolean): void;
  /** The same for another player. */
  playerAttack(id: string, arm: number): void;
  tracer(from: Vec3, to: Vec3): void;
  impact(at: Vec3, kind: Impact): void;
  /** HP taken from an opponent, shown where the hit landed. */
  damage(at: Vec3, amount: number, kind: "body" | "head" | "kill" | "shield"): void;
  /** A hit on a shield, with more debris when it breaks. */
  shieldHit(at: Vec3, broke: boolean): void;
  /** Shakes the shield in the hands of the local player. */
  jolt(): void;
  explosion(at: Vec3, radius: number): void;
  /** Side view of a weapon for the menu, as an image address. */
  picture(arm: number, skin: SkinKey | null): string;
  /** The same for a suit of armour, worn by a fighter. */
  armorPicture(armor: number): string;
}
