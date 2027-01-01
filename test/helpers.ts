import { SPAWNS, type Box } from "../src/shared/arena.ts";
import { freshLoadout, type Command, type SimState } from "../src/shared/player.ts";

export const DT = 1 / 60;
export const FLOOR: Box = { kind: "floor", min: { x: -50, y: -1, z: -50 }, max: { x: 50, y: 0, z: 50 } };

export const makeBox = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box =>
  ({ kind: "wall", min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });

export const makePlayer = (over: Partial<SimState> = {}): SimState =>
  ({ ...freshLoadout(), x: 0, y: 0, z: 0, shotSeq: 0, grounded: true, ...over });

export const command = (over: Partial<Command> = {}): Command =>
  ({ buttons: 0, yaw: 0, pitch: 0, slot: 0, ...over });

export const SPAWN_A = SPAWNS[0];
