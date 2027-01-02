import { armOf, type SimState } from "./player.ts";
import type { Vec3 } from "./vec.ts";
import { Arm } from "./weapons.ts";

/** The shield covers 60 degrees to either side of where its bearer looks. */
const COVER_COSINE = Math.cos(Math.PI / 3);
/** Share of an explosion in front that the shield takes. */
const BLAST_SHARE = 0.5;
/** An explosion this low and this close goes off under the edge of the shield. */
const UNDER_HEIGHT = 0.6;
const UNDER_DISTANCE = 1;

/** In hand, in one piece, and past the moment it takes to raise it. A shot fired just before keeps it down for as long as its cooldown. */
export const isShieldUp = (s: SimState): boolean =>
  s.alive && armOf(s) === Arm.SHIELD && s.secondaryAmmo > 0 && s.cooldown === 0 && s.dashTicks === 0;

interface Bearer extends Vec3 { yaw?: number; shielded?: boolean; }

/** Whether a raised shield stands between its bearer and an attack from `from`. Height does not matter. */
export function isCovered(bearer: Bearer, from: Vec3): boolean {
  if (!bearer.shielded || bearer.yaw === undefined) { return false; }
  const dx = from.x - bearer.x;
  const dz = from.z - bearer.z;
  // The view direction is (-sin, -cos).
  return -Math.sin(bearer.yaw) * dx - Math.cos(bearer.yaw) * dz > COVER_COSINE * Math.hypot(dx, dz);
}

/** Share of an explosion that the shield takes: half from the front, nothing from the sides, behind, or underfoot. */
export function blastCover(bearer: Bearer, at: Vec3): number {
  const under = at.y - bearer.y < UNDER_HEIGHT && Math.hypot(at.x - bearer.x, at.z - bearer.z) < UNDER_DISTANCE;
  return !under && isCovered(bearer, at) ? BLAST_SHARE : 0;
}

/** Splits a hit between the shield, which takes `share` of it while it lasts, and the bearer, who gets the rest. */
export function splitHit(damage: number, share: number, durability: number): { blocked: number; through: number } {
  const blocked = Math.min(durability, Math.round(damage * share));
  return { blocked, through: damage - blocked };
}
