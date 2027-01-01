import type { Vec3 } from "../shared/vec.ts";

/**
 * Everything the game needs from a graphics engine, in plain data only.
 * Supporting another engine means writing one more class that implements GameView.
 *
 * Units are metres and radians. Y is up, and yaw 0 looks along -Z.
 */
export interface CameraPose extends Vec3 { yaw: number; pitch: number; roll: number; }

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
  slot: number;
  alive: boolean;
}

export interface HeldWeapon {
  slot: number;
  speed: number;
  grounded: boolean;
  /** Reload progress from 0 to 1, or 0 when not reloading. */
  reloading: number;
  empty: boolean;
}

/** One complete picture. Objects missing from the lists disappear from the screen. */
export interface Frame {
  camera: CameraPose;
  /** Null hides the first-person weapon. */
  weapon: HeldWeapon | null;
  players: readonly PlayerPose[];
  grenades: readonly (Vec3 & { id: string })[];
}

export type Impact = "wall" | "body" | "head";

export interface GameView {
  drawFrame(dt: number, frame: Frame): void;
  /** Background shown behind the menu before a game starts. */
  drawMenu(seconds: number): void;
  /** Mouse movement, for weapon sway. */
  look(dx: number, dy: number): void;
  /** Plays the local player's attack animation. */
  attack(slot: number): void;
  /** The same for another player. */
  playerAttack(id: string, slot: number): void;
  tracer(from: Vec3, to: Vec3): void;
  impact(at: Vec3, kind: Impact): void;
  explosion(at: Vec3): void;
}
