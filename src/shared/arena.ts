import type { Vec3 } from "./vec.ts";

/** What a box stands for. The rules treat every box alike; the client uses this to decide how it looks. */
export type BoxKind =
  | "floor" | "wall" | "shield" | "container" | "crate" | "barrier" | "machine"
  | "pier" | "deck" | "stair" | "bridge" | "balcony" | "parapet";
export interface Box { min: Vec3; max: Vec3; kind: BoxKind; }
export interface Spawn extends Vec3 { yaw: number; }

export const ARENA_HALF_X = 22;
export const ARENA_HALF_Z = 15;
export const WALL_HEIGHT = 6;
/** Walking height of the upper level: the centre deck, the bridges, and the balconies. */
export const UPPER_LEVEL = 3;
const SLAB = 0.4;
const STEP_RISE = 0.5;
const STEP_RUN = 0.8;

/** Box from its floor-plan edges, base height, and height. */
const box = (kind: BoxKind, x0: number, x1: number, z0: number, z1: number, height: number, base = 0): Box =>
  ({ kind, min: { x: x0, y: base, z: z0 }, max: { x: x1, y: base + height, z: z1 } });

/** Same box seen from the other side, so both players get an identical map. */
const rotated = (b: Box): Box => ({
  kind: b.kind,
  min: { x: -b.max.x, y: b.min.y, z: -b.max.z },
  max: { x: -b.min.x, y: b.max.y, z: -b.min.z },
});

/** Solid steps climbing from `x` in direction `dir` along the X axis. */
const stairs = (x: number, dir: 1 | -1, z0: number, z1: number, steps: number): Box[] =>
  Array.from({ length: steps }, (_, i) => {
    const a = x + dir * STEP_RUN * i;
    const b = a + dir * STEP_RUN;
    return box("stair", Math.min(a, b), Math.max(a, b), z0, z1, STEP_RISE * (i + 1));
  });

const shell: Box[] = [
  box("floor", -ARENA_HALF_X - 1, ARENA_HALF_X + 1, -ARENA_HALF_Z - 1, ARENA_HALF_Z + 1, 1, -1),
  box("wall", -ARENA_HALF_X - 1, ARENA_HALF_X + 1, ARENA_HALF_Z, ARENA_HALF_Z + 1, WALL_HEIGHT),
  box("wall", -ARENA_HALF_X - 1, ARENA_HALF_X + 1, -ARENA_HALF_Z - 1, -ARENA_HALF_Z, WALL_HEIGHT),
  box("wall", ARENA_HALF_X, ARENA_HALF_X + 1, -ARENA_HALF_Z, ARENA_HALF_Z, WALL_HEIGHT),
  box("wall", -ARENA_HALF_X - 1, -ARENA_HALF_X, -ARENA_HALF_Z, ARENA_HALF_Z, WALL_HEIGHT),
];

const centre: Box[] = [
  // One roof over the crossing of two tunnels.
  box("deck", -4, 4, -3.5, 3.5, SLAB, UPPER_LEVEL - SLAB),
  box("machine", -0.9, 0.9, -0.9, 0.9, 1.3, UPPER_LEVEL),
];

/**
 * Everything on one half of the map. The other half is the same, rotated 180 degrees.
 * Three ground lanes run between the spawns. The upper level loops over all of them.
 */
const half: Box[] = [
  // Legs of the centre building. The gaps between them form the crossing.
  box("pier", -4, -1.2, 1.6, 3.5, UPPER_LEVEL - SLAB),
  box("pier", -4, -1.2, -3.5, -1.6, UPPER_LEVEL - SLAB),
  ...stairs(-8, 1, 1.7, 3.5, 5),
  box("parapet", -4, -3.7, -3.5, -0.6, 1, UPPER_LEVEL),

  // Balcony along one side, its stairs at the home end, and the bridge to the centre.
  box("balcony", -7, 9, 11, 15, UPPER_LEVEL),
  ...stairs(-11, 1, 12.6, 15, 5),
  box("bridge", -1.2, 1.2, 3.5, 11, SLAB, UPPER_LEVEL - SLAB),
  box("pier", -0.6, 0.6, 6.7, 7.9, UPPER_LEVEL - SLAB),
  box("parapet", -6.4, -2.4, 11, 11.3, 1, UPPER_LEVEL),
  box("parapet", 3, 7.4, 11, 11.3, 1, UPPER_LEVEL),
  box("crate", 4.4, 5.8, 13.4, 14.8, 1.2, UPPER_LEVEL),

  // Spawn: a shield against shots down the middle.
  box("shield", -15, -14.2, -3, 3, 3),

  // Balcony-side lane.
  box("container", -13, -7.6, 6, 8.4, 2.6),
  box("crate", -14.8, -13.2, 7.4, 9, 1.2),
  box("barrier", -4.6, -3.9, 5.2, 8.2, 1.1),

  // Open-side lane, with a low lookout in the corner.
  box("crate", -9.9, -8.1, -7.9, -6.1, 1.2),
  box("crate", -9.9, -8.1, -9.6, -7.9, 2.2),
  box("barrier", -6.6, -5.9, -6, -3.8, 1.1),
  box("machine", -13.8, -11.4, -10.4, -8.8, 1.8),
  box("deck", -22, -17, -15, -11.4, 1.5),
  ...stairs(-15.4, -1, -14.6, -12, 2),
  box("parapet", -19.8, -17, -11.7, -11.4, 1, 1.5),
];

export const ARENA: readonly Box[] = [...shell, ...centre, ...half, ...half.map(rotated)];

/** One spawn per team, facing the centre. */
export const SPAWNS: readonly [Spawn, Spawn] = [
  { x: -19, y: 0, z: 0, yaw: -Math.PI / 2 },
  { x: 19, y: 0, z: 0, yaw: Math.PI / 2 },
];
