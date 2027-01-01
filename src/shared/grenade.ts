import type { Box } from "./arena.ts";
import { moveAxis, rayBox, rayWorld } from "./collision.ts";
import type { TargetPose } from "./combat.ts";
import { GRAVITY, PLAYER_HALF_WIDTH, TICK_RATE } from "./constants.ts";
import { eyeOf, type SimState } from "./player.ts";
import { along, directionFrom, type Vec3 } from "./vec.ts";
import { Arm, GRENADE_FUSE_TICKS } from "./weapons.ts";

export const GRENADE_RADIUS = 0.12;
export const BLAST_RADIUS = 6;
export const SELF_DAMAGE_SCALE = 0.5;
const SMOKE_FUSE_TICKS = Math.round(0.9 * TICK_RATE);
export const THROW_SPEED = 17;
export const THROW_LIFT = 3;
const BOUNCE = 0.42;
const FLOOR_FRICTION = 0.75;


export const ROCKET_SPEED = 30;
export const ROCKET_BLAST_RADIUS = 6;
const ROCKET_RADIUS = 0.15;
const ROCKET_TICKS = 4 * TICK_RATE;

export const SMOKE_RADIUS = 2.8;
export const SMOKE_TICKS = 7 * TICK_RATE;
/** Height of the middle of a cloud above the spot where the grenade went off. */
export const SMOKE_LIFT = 1.1;
/** The edge of a cloud is too thin to hide anyone. */
const SMOKE_DENSE = 0.85;

export interface GrenadeBody extends Vec3 { vx: number; vy: number; vz: number; fuse: number; /** A rocket that ended on the target itself. */ direct?: true; }

export function throwGrenade(s: SimState, yaw: number, pitch: number, arm: number = Arm.GRENADE, fuse = GRENADE_FUSE_TICKS): GrenadeBody {
  const dir = directionFrom(yaw, pitch);
  return {
    ...eyeOf(s),
    vx: dir.x * THROW_SPEED + s.vx * 0.5,
    vy: dir.y * THROW_SPEED + THROW_LIFT,
    vz: dir.z * THROW_SPEED + s.vz * 0.5,
    fuse: arm === Arm.SMOKE ? SMOKE_FUSE_TICKS : fuse,
  };
}

/** A live grenade that falls from the hand of someone who was just killed. */
export const dropGrenade = (s: SimState): GrenadeBody =>
  ({ x: s.x, y: s.y + s.height / 2, z: s.z, vx: 0, vy: 0, vz: 0, fuse: GRENADE_FUSE_TICKS - s.cookTicks });

/** Next state of a grenade in flight. It explodes once `fuse` reaches zero. */
export function stepGrenade(g: GrenadeBody, dt: number, boxes: readonly Box[]): GrenadeBody {
  const p = { x: g.x, y: g.y, z: g.z };
  const vy = g.vy - GRAVITY * dt;
  const size = GRENADE_RADIUS * 2;
  const hitX = moveAxis(p, "x", g.vx * dt, GRENADE_RADIUS, size, boxes);
  const hitZ = moveAxis(p, "z", g.vz * dt, GRENADE_RADIUS, size, boxes);
  const hitY = moveAxis(p, "y", vy * dt, GRENADE_RADIUS, size, boxes);
  const grip = hitY ? FLOOR_FRICTION : 1;
  return {
    ...p,
    vx: g.vx * (hitX ? -BOUNCE : 1) * grip,
    vy: hitY ? (Math.abs(vy) < 1 ? 0 : -vy * BOUNCE) : vy,
    vz: g.vz * (hitZ ? -BOUNCE : 1) * grip,
    fuse: g.fuse - 1,
  };
}

export function launchRocket(s: SimState, yaw: number, pitch: number): GrenadeBody {
  const dir = directionFrom(yaw, pitch);
  return { ...eyeOf(s), vx: dir.x * ROCKET_SPEED, vy: dir.y * ROCKET_SPEED, vz: dir.z * ROCKET_SPEED, fuse: ROCKET_TICKS };
}

/** Next state of a rocket. It flies straight, and its fuse drops to zero where it touches the map or the target. */
export function stepRocket(r: GrenadeBody, dt: number, target: TargetPose | null, boxes: readonly Box[]): GrenadeBody {
  const speed = Math.hypot(r.vx, r.vy, r.vz);
  const dir = { x: r.vx / speed, y: r.vy / speed, z: r.vz / speed };
  const reach = speed * dt;
  const half = PLAYER_HALF_WIDTH + ROCKET_RADIUS;
  const body = target ? rayBox(r, dir,
    { x: target.x - half, y: target.y - ROCKET_RADIUS, z: target.z - half },
    { x: target.x + half, y: target.y + target.height + ROCKET_RADIUS, z: target.z + half }) : Infinity;
  const wall = rayWorld(r, dir, reach + ROCKET_RADIUS, boxes);
  const at = Math.min(wall, body);
  if (at >= reach + ROCKET_RADIUS) { return { ...r, ...along(r, dir, reach), fuse: r.fuse - 1 }; }
  // Goes off just short of the surface, so that the blast is not inside the wall.
  return { ...r, ...along(r, dir, Math.max(0, at - ROCKET_RADIUS)), fuse: 0, ...(body < wall && { direct: true as const }) };
}

/** True when a cloud of smoke lies across the line between two points. */
export const smokeBetween = (from: Vec3, to: Vec3, smokes: Iterable<Vec3>): boolean => {
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const lengthSquared = Math.max(d.x * d.x + d.y * d.y + d.z * d.z, 1e-9);
  for (const s of smokes) {
    const c = { x: s.x - from.x, y: s.y + SMOKE_LIFT - from.y, z: s.z - from.z };
    const t = Math.max(0, Math.min(1, (c.x * d.x + c.y * d.y + c.z * d.z) / lengthSquared));
    if (Math.hypot(c.x - d.x * t, c.y - d.y * t, c.z - d.z * t) < SMOKE_RADIUS * SMOKE_DENSE) { return true; }
  }
  return false;
};
