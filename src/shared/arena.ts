import type { Vec3 } from "./vec.ts";

export type BoxKind = "floor" | "wall" | "cover" | "crate" | "platform" | "pillar";
export interface Box { min: Vec3; max: Vec3; kind: BoxKind; }
export interface Spawn extends Vec3 { yaw: number; }

export const ARENA_HALF_X = 22;
export const ARENA_HALF_Z = 15;
const WALL_HEIGHT = 6;

/** Box from its floor-plan centre, size, and base height. */
function box(kind: BoxKind, cx: number, cz: number, sx: number, sz: number, height: number, base = 0): Box {
  return {
    kind,
    min: { x: cx - sx / 2, y: base, z: cz - sz / 2 },
    max: { x: cx + sx / 2, y: base + height, z: cz + sz / 2 },
  };
}

/** Same box seen from the other side, so both players get an identical map. */
const rotated = (b: Box): Box => ({
  kind: b.kind,
  min: { x: -b.max.x, y: b.min.y, z: -b.max.z },
  max: { x: -b.min.x, y: b.max.y, z: -b.min.z },
});

const stairs = (cx: number, cz: number, dx: number, width: number, steps: number): Box[] =>
  Array.from({ length: steps }, (_, i) =>
    box("platform", cx + dx * i, cz, Math.abs(dx), width, 0.5 * (i + 1)));

const shell: Box[] = [
  box("floor", 0, 0, ARENA_HALF_X * 2 + 2, ARENA_HALF_Z * 2 + 2, 1, -1),
  box("wall", 0, ARENA_HALF_Z + 0.5, ARENA_HALF_X * 2 + 2, 1, WALL_HEIGHT),
  box("wall", 0, -ARENA_HALF_Z - 0.5, ARENA_HALF_X * 2 + 2, 1, WALL_HEIGHT),
  box("wall", ARENA_HALF_X + 0.5, 0, 1, ARENA_HALF_Z * 2, WALL_HEIGHT),
  box("wall", -ARENA_HALF_X - 0.5, 0, 1, ARENA_HALF_Z * 2, WALL_HEIGHT),
];

const centre: Box[] = [
  box("platform", 0, 0, 7, 6, 1.5),
  box("pillar", 0, 0, 1.4, 3.2, 3, 1.5),
];

/** Everything on one half of the map. The other half is the same, rotated 180 degrees. */
const half: Box[] = [
  // Blocks the spawn-to-spawn sightline.
  box("cover", -14.5, 0, 1, 7, 3),
  // Steps up to the centre platform.
  ...stairs(-4.55, 0, 0.7, 3, 2),
  // Raised ledge along one side, reached by stairs from the home end.
  box("platform", 1, 13, 12, 4, 2.5),
  ...stairs(-8.15, 13, 0.9, 4, 4),
  box("crate", 3, 11.6, 1.6, 1, 1.1, 2.5),
  // Cover in the lanes.
  box("crate", -9.5, 6.2, 1.8, 1.8, 1.2),
  box("crate", -9.5, 7.9, 1.6, 1.6, 2.2),
  box("crate", -8.6, -5.6, 1.8, 1.8, 1.2),
  box("cover", -3.8, 7, 4.4, 0.8, 2.4),
  box("crate", -17.2, -10.5, 2, 2, 1.6),
  box("cover", -12.5, -9.6, 0.8, 4, 2.4),
];

export const ARENA: readonly Box[] = [...shell, ...centre, ...half, ...half.map(rotated)];

/** One spawn per team, facing the centre. */
export const SPAWNS: readonly [Spawn, Spawn] = [
  { x: -19, y: 0, z: 0, yaw: -Math.PI / 2 },
  { x: 19, y: 0, z: 0, yaw: Math.PI / 2 },
];
