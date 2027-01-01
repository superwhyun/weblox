import type { Box } from "./arena.ts";
import { moveAxis } from "./collision.ts";
import { GRAVITY, TICK_RATE } from "./constants.ts";
import { eyeOf, type SimState } from "./player.ts";
import { directionFrom, type Vec3 } from "./vec.ts";

export const GRENADE_RADIUS = 0.12;
export const BLAST_RADIUS = 6;
export const SELF_DAMAGE_SCALE = 0.5;
const FUSE_TICKS = Math.round(1.5 * TICK_RATE);
export const THROW_SPEED = 17;
export const THROW_LIFT = 3;
const BOUNCE = 0.42;
const FLOOR_FRICTION = 0.75;

export interface GrenadeBody extends Vec3 { vx: number; vy: number; vz: number; fuse: number; }

export function throwGrenade(s: SimState, yaw: number, pitch: number): GrenadeBody {
  const dir = directionFrom(yaw, pitch);
  return {
    ...eyeOf(s),
    vx: dir.x * THROW_SPEED + s.vx * 0.5,
    vy: dir.y * THROW_SPEED + THROW_LIFT,
    vz: dir.z * THROW_SPEED + s.vz * 0.5,
    fuse: FUSE_TICKS,
  };
}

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
