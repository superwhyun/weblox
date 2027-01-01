import type { Box } from "./arena.ts";
import type { Vec3 } from "./vec.ts";

export type Axis = "x" | "y" | "z";

/** Contact tolerance, so a body resting exactly on a face does not count as inside it. */
const EPS = 1e-6;

/** True when a body (feet at `p`) overlaps the box. */
export function overlapsBox(p: Vec3, half: number, height: number, b: Box): boolean {
  return p.x + half > b.min.x + EPS && p.x - half < b.max.x - EPS
    && p.y + height > b.min.y + EPS && p.y < b.max.y - EPS
    && p.z + half > b.min.z + EPS && p.z - half < b.max.z - EPS;
}

export const overlapsAny = (p: Vec3, half: number, height: number, boxes: readonly Box[]): boolean =>
  boxes.some((b) => overlapsBox(p, half, height, b));

/**
 * Moves `p` along one axis and stops at the first face it runs into.
 * Mutates `p` and returns whether it was blocked. Assumes the move is shorter
 * than the thinnest box, which the speed limits guarantee.
 */
export function moveAxis(
  p: Vec3, axis: Axis, delta: number, half: number, height: number, boxes: readonly Box[],
): boolean {
  if (delta === 0) { return false; }
  p[axis] += delta;
  const lead = axis === "y" ? height : half;
  const trail = axis === "y" ? 0 : half;
  let blocked = false;
  for (const b of boxes) {
    if (!overlapsBox(p, half, height, b)) { continue; }
    p[axis] = delta > 0 ? b.min[axis] - lead : b.max[axis] + trail;
    blocked = true;
  }
  return blocked;
}

/** Distance along a ray to an axis-aligned box, or Infinity when it misses. */
export function rayBox(origin: Vec3, dir: Vec3, min: Vec3, max: Vec3): number {
  let near = 0;
  let far = Infinity;
  for (const axis of ["x", "y", "z"] as const) {
    if (Math.abs(dir[axis]) < 1e-12) {
      if (origin[axis] < min[axis] || origin[axis] > max[axis]) { return Infinity; }
      continue;
    }
    const a = (min[axis] - origin[axis]) / dir[axis];
    const b = (max[axis] - origin[axis]) / dir[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) { return Infinity; }
  }
  return near;
}

/** Distance to the closest map surface along a ray, capped at `range`. */
export function rayWorld(origin: Vec3, dir: Vec3, range: number, boxes: readonly Box[]): number {
  let best = range;
  for (const b of boxes) { best = Math.min(best, rayBox(origin, dir, b.min, b.max)); }
  return best;
}
