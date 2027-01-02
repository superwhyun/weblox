import type { Box } from "./arena.ts";
import { rayBox, rayWorld } from "./collision.ts";
import { HEAD_HALF_WIDTH, HEAD_SIZE, PLAYER_HALF_WIDTH } from "./constants.ts";
import { eyeOf, isScoped, type Action, type SimState } from "./player.ts";
import { isCovered } from "./shield.ts";
import { along, directionFrom, distance, type Vec3 } from "./vec.ts";
import { WEAPONS, type WeaponSpec } from "./weapons.ts";

/** Extra reach around a target for melee swings, in metres. */
const MELEE_PADDING = 0.35;

/** `yaw` is where the target looks. Without it nobody counts as behind them. */
export interface TargetPose extends Vec3 { height: number; yaw?: number; /** Holds a raised shield. */ shielded?: boolean; }
/** `head` marks any critical hit: one in the head, or a stab in the back. */
export interface ShotResult { from: Vec3; to: Vec3; hit: boolean; head: boolean; damage: number; /** Struck a raised shield, where no hit is critical. */ blocked: boolean; }

/** Being behind someone means within 60 degrees of the line straight out of their back. */
const BACK_COSINE = Math.cos(Math.PI / 3);

export function isBehind(attacker: Vec3, target: TargetPose): boolean {
  if (target.yaw === undefined) { return false; }
  const dx = attacker.x - target.x;
  const dz = attacker.z - target.z;
  // The view direction is (-sin, -cos), so the back points the other way.
  return Math.sin(target.yaw) * dx + Math.cos(target.yaw) * dz > BACK_COSINE * Math.hypot(dx, dz);
}

/** Repeatable pseudo-random value in [0, 1), so both sides agree on the spread of a shot. */
function noise(seed: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

/** Keeps the seeds of extra pellets clear of every shot number. */
const PELLET_SEED = 0x20000;

export function shotDirection(s: SimState, yaw: number, pitch: number, action: Action, pellet = 0): Vec3 {
  const w = WEAPONS[action.arm]!;
  const seed = action.seq * 2 + pellet * PELLET_SEED;
  const moving = Math.hypot(s.vx, s.vz) > 1;
  const cone = (w.scoped && isScoped(s) ? 0 : w.spread) + (s.grounded ? (moving ? w.moveSpread : 0) : w.airSpread);
  const radius = cone * Math.sqrt(noise(seed));
  const angle = noise(seed + 1) * Math.PI * 2;
  return directionFrom(yaw + Math.cos(angle) * radius, pitch + Math.sin(angle) * radius);
}

const column = (p: Vec3, half: number, from: number, to: number) => ({
  min: { x: p.x - half, y: p.y + from, z: p.z - half },
  max: { x: p.x + half, y: p.y + to, z: p.z + half },
});

/** Resolves every pellet of a shot. Guns other than the shotgun have just one. */
export const resolveShots = (
  shooter: SimState, yaw: number, pitch: number, action: Action, target: TargetPose | null, boxes: readonly Box[],
): ShotResult[] => Array.from({ length: WEAPONS[action.arm]!.pellets }, (_, pellet) =>
  resolveShot(shooter, yaw, pitch, action, target, boxes, pellet));

/** Resolves one bullet or melee swing against the map and, when given, one target. */
export function resolveShot(
  shooter: SimState, yaw: number, pitch: number, action: Action,
  target: TargetPose | null, boxes: readonly Box[], pellet = 0,
): ShotResult {
  const weapon = WEAPONS[action.arm]!;
  const from = eyeOf(shooter);
  const dir = shotDirection(shooter, yaw, pitch, action, pellet);
  const wall = rayWorld(from, dir, weapon.range, boxes);
  const miss: ShotResult = { from, to: along(from, dir, wall), hit: false, head: false, damage: 0, blocked: false };
  if (!target) { return miss; }

  const pad = action.kind === "melee" ? MELEE_PADDING : 0;
  const neck = target.height - HEAD_SIZE;
  const body = column(target, PLAYER_HALF_WIDTH + pad, 0, neck);
  const skull = column(target, HEAD_HALF_WIDTH + pad, neck, target.height);
  const bodyAt = rayBox(from, dir, body.min, body.max);
  const headAt = rayBox(from, dir, skull.min, skull.max);
  const at = Math.min(bodyAt, headAt);
  if (at >= wall) { return miss; }

  if (isCovered(target, shooter)) {
    return { from, to: along(from, dir, at), hit: true, head: false, damage: weapon.damage, blocked: true };
  }
  if (action.stab && weapon.backstab && isBehind(shooter, target)) {
    return { from, to: along(from, dir, at), hit: true, head: true, damage: weapon.backstab, blocked: false };
  }
  const head = headAt < bodyAt && weapon.headMultiplier > 1;
  const damage = Math.round(weapon.damage * (head ? weapon.headMultiplier : 1));
  return { from, to: along(from, dir, at), hit: true, head, damage, blocked: false };
}

/** Distance from an explosion to a target's chest, or Infinity when it is out of reach or behind a wall. */
function blastDistance(centre: Vec3, target: TargetPose, radius: number, boxes: readonly Box[]): number {
  const chest = { x: target.x, y: target.y + target.height * 0.6, z: target.z };
  const d = distance(centre, chest);
  if (d >= radius) { return Infinity; }
  if (d <= 0.01) { return d; }
  const dir = { x: (chest.x - centre.x) / d, y: (chest.y - centre.y) / d, z: (chest.z - centre.z) / d };
  return rayWorld(centre, dir, d, boxes) < d ? Infinity : d;
}

/** Damage of a grenade: full at the centre, zero at the edge, blocked by walls. */
export const blastDamage = (centre: Vec3, target: TargetPose, radius: number, max: number, boxes: readonly Box[]): number =>
  Math.round(max * Math.max(0, 1 - blastDistance(centre, target, radius, boxes) / radius));

/** Damage of a rocket: full on a direct hit, otherwise the same anywhere within the blast. */
export const rocketDamage = (centre: Vec3, target: TargetPose, direct: boolean, weapon: WeaponSpec, radius: number, boxes: readonly Box[]): number =>
  (direct ? weapon.damage : blastDistance(centre, target, radius, boxes) < radius ? weapon.splash ?? 0 : 0);
