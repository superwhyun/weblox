import { expect, test } from "vitest";
import { Replay, type Scene } from "../src/client/replay.ts";
import type { PlayerPose } from "../src/client/view.ts";
import type { Box } from "../src/shared/arena.ts";

const pose = (id: string, x: number, z: number, alive = true): PlayerPose => ({
  id, own: id === "winner", x, y: 0, z, yaw: 0, pitch: 0, height: 1.8, forward: 3, right: 0, grounded: true, sliding: false, dashing: false, arm: 0, skin: null, armor: 0, alive,
});
/** The loser walks sideways at 1 m/s and dies at `death`. */
const scene = (at: number, death: number): Scene => ({ players: [pose("winner", 0, 0), pose("loser", at / 1000, -6, at < death)], grenades: [], smokes: [] });

function recorded(walls: Box[] = [], death = 5000, began = 0): Replay {
  const replay = new Replay(walls);
  for (let at = began; at <= death + 250; at += 20) { replay.record(at, () => scene(at, death)); }
  replay.killed(death, "winner");
  return replay;
}
const loserAt = (frame: ReturnType<Replay["frame"]>) => frame!.players.find((p) => p.id === "loser")!;

test("plays the last moments, slows down at the kill, and then stands still", () => {
  const replay = recorded();
  expect(replay.frame(5100)).toBeNull();
  const begin = 5250;
  expect(loserAt(replay.frame(begin)).x).toBeCloseTo(3.7);
  expect(loserAt(replay.frame(begin + 1000)).x).toBeCloseTo(4.7);
  const slow = [1200, 1300].map((t) => loserAt(replay.frame(begin + t)).x);
  expect(slow[1]! - slow[0]!).toBeCloseTo(0.04);
  const end = replay.frame(begin + 2400);
  expect(loserAt(end)).toMatchObject({ alive: false });
  const still = replay.frame(begin + 2500)!;
  expect([loserAt(still).x, loserAt(still).forward, still.dt]).toEqual([loserAt(end).x, 0, 0.1]);
});

test("everything short happens again once, at its moment", () => {
  const replay = new Replay([]);
  const seen: string[] = [];
  for (const [at, name] of [[3000, "too early"], [4500, "miss"], [5000, "hit"]] as const) { replay.event(at, () => seen.push(name)); }
  for (let at = 2900; at <= 5250; at += 20) { replay.record(at, () => scene(at, 5000)); }
  replay.killed(5000, "winner");
  replay.frame(5250);
  replay.frame(6100);
  expect(seen).toEqual(["miss"]);
  for (let at = 6100; at < 8000; at += 16) { replay.frame(at); }
  expect(seen).toEqual(["miss", "hit"]);
});

test("the camera sits behind the winner, looks at the loser, and stays out of walls", () => {
  const open = recorded().frame(5250)!.camera;
  expect(open.z).toBeGreaterThan(1);
  // Seen from the camera, one of them is left of the middle and the other one right, and neither is outside the picture.
  const side = (x: number, z: number) => Math.sin(open.yaw - Math.atan2(open.x - x, open.z - z));
  const [winner, loser] = [side(0, 0), side(3.7, -6)];
  expect(winner * loser).toBeLessThan(0);
  expect(Math.max(Math.abs(winner), Math.abs(loser))).toBeLessThan(Math.sin(0.65));
  const wall: Box = { min: { x: -9, y: 0, z: 1 }, max: { x: 9, y: 9, z: 2 }, kind: "wall" as never };
  const tight = recorded([wall]);
  for (let t = 5250; t < 8000; t += 50) { expect(tight.frame(t)!.camera.z).toBeLessThan(1); }
});

test("a short round starts where the recording starts, skipping ends it, and a new round forgets it", () => {
  const short = recorded([], 5000, 4600);
  expect(loserAt(short.frame(5250)).x).toBeCloseTo(4.6);
  short.skip(5300);
  expect(short.playing).toBe(true);
  short.skip(6000);
  expect([short.playing, short.frame(6010)]).toEqual([false, null]);
  short.clear();
  expect(short.frame(7000)).toBeNull();
  expect(new Replay([]).frame(1)).toBeNull();
});
