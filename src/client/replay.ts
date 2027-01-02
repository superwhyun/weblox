import type { Box } from "../shared/arena.ts";
import { rayWorld } from "../shared/collision.ts";
import { distance, type Vec3 } from "../shared/vec.ts";
import type { CameraPose, Frame, PlayerPose } from "./view.ts";

export type Scene = Pick<Frame, "players" | "grenades" | "smokes">;

/** What is shown around the kill, in milliseconds of the round, and when it slows down. */
const BEFORE = 1300;
const SLOW_BEFORE = 260;
const AFTER = 200;
const SLOW = 0.4;
/** Screens faster than this are not recorded in full. */
const STEP = 12;
/** Someone who was jumping anyway should not skip the replay by accident. */
const NO_SKIP = 500;

/** Places for the camera around the winner: how far back, to the right, and up. The first one with room is taken. The gun is on the right. */
const SEATS = [{ back: 1.45, right: 1.75, up: 0.1 }, { back: 2.3, right: -0.9, up: 0.35 }, { back: 1.5, right: 0, up: 1.5 }] as const;
type Seat = (typeof SEATS)[number];
const ROOM = 1.6;
/** How far the camera turns from the loser towards the winner, so that the weapon is in the picture. */
const TURN = 0.4;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mixAngle = (a: number, b: number, t: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

/** Things in both scenes move from one to the other. The rest stays as it was in the first. */
function blend<T extends Vec3 & { id: string }>(from: readonly T[], to: readonly T[], t: number, more: (a: T, b: T) => Partial<T>): T[] {
  return from.map((a) => {
    const b = to.find((other) => other.id === a.id);
    return b ? { ...a, x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t), ...more(a, b) } : a;
  });
}

/** Remembers the last moments of a round and plays them again from behind the winner. Uses only what this screen showed anyway. */
export class Replay {
  private shots: { at: number; scene: Scene }[] = [];
  private events: { at: number; run: () => void }[] = [];
  private kill: { at: number; winner: string } | null = null;
  private start = 0;
  private from = 0;
  private shown = 0;
  private lastNow = 0;
  private seat: Seat = SEATS[0];
  private yaw = 0;
  private done = false;

  constructor(private readonly walls: readonly Box[]) {}

  get playing(): boolean { return this.start > 0 && !this.done; }

  /** Everything is forgotten when a new round starts. */
  clear(): void { this.shots = []; this.events = []; this.kill = null; this.start = 0; this.done = false; }

  record(now: number, scene: () => Scene): void {
    if (this.start > 0 || now - (this.shots.at(-1)?.at ?? -STEP) < STEP) { return; }
    this.shots.push({ at: now, scene: scene() });
    if (this.kill) { return; }
    const old = now - BEFORE - 1000;
    while (this.shots[0]!.at < old) { this.shots.shift(); }
    while (this.events[0] && this.events[0].at < old) { this.events.shift(); }
  }

  /** Something short, such as a shot, that has to happen again at the same moment. */
  event(now: number, run: () => void): void { if (this.start === 0) { this.events.push({ at: now, run }); } }

  /** The round was decided. The replay begins a little later, because the fall belongs to it. */
  killed(now: number, winner: string): void { this.kill ??= { at: now, winner }; }

  skip(now: number): void { if (this.playing && now - this.start > NO_SKIP) { this.done = true; } }

  /** The picture to draw instead of the game, or null when there is none. */
  frame(now: number): (Scene & { dt: number; camera: CameraPose }) | null {
    if (!this.kill || this.done) { return null; }
    if (this.start === 0 && !this.begin(now)) { return null; }
    const end = this.kill.at + AFTER;
    const slowAt = Math.max(this.from, this.kill.at - SLOW_BEFORE);
    const played = this.from + now - this.start;
    const at = Math.min(end, played < slowAt ? played : slowAt + (played - slowAt) * SLOW);
    const still = at === end && this.shown === end;
    // The last picture stands still, but whoever is falling may reach the ground.
    const dt = (still ? now - this.lastNow : at - this.shown) / 1000;
    for (const e of this.events) { if (e.at > this.shown && e.at <= at) { e.run(); } }
    this.shown = at;
    this.lastNow = now;
    const scene = this.sceneAt(at);
    const { winner } = this.kill;
    // The server's word about a death may have arrived too late to be recorded.
    const players = scene.players.map((p) => ({
      ...p, ...(still && { forward: 0, right: 0 }), alive: p.id === winner || at < this.kill!.at,
    }));
    return { ...scene, players, dt, camera: this.camera(scene.players, dt) };
  }

  private begin(now: number): boolean {
    const { at, winner } = this.kill!;
    const first = this.shots[0];
    if (!first || now < at + AFTER) { return false; }
    const { players } = this.sceneAt(at);
    const [a, b] = [players.find((p) => p.id === winner), players.find((p) => p.id !== winner)];
    if (!a || !b) { this.done = true; return false; }
    this.start = now;
    this.from = Math.max(first.at, at - BEFORE);
    this.shown = this.from;
    this.lastNow = now;
    const opening = this.sceneAt(this.from).players;
    this.yaw = this.bearing(opening) ?? a.yaw;
    const towards = this.bearing(players) ?? a.yaw;
    const room = SEATS.map((seat) => this.place(a, towards, seat).room);
    this.seat = SEATS[room.findIndex((r) => r >= ROOM)] ?? SEATS[room.indexOf(Math.max(...room))]!;
    return true;
  }

  private sceneAt(at: number): Scene {
    const next = this.shots.findIndex((s) => s.at > at);
    if (next <= 0) { return (next === 0 ? this.shots[0]! : this.shots.at(-1)!).scene; }
    const [a, b] = [this.shots[next - 1]!, this.shots[next]!];
    const t = (at - a.at) / (b.at - a.at);
    return {
      players: blend<PlayerPose>(a.scene.players, b.scene.players, t, (p, q) => ({
        yaw: mixAngle(p.yaw, q.yaw, t), pitch: mix(p.pitch, q.pitch, t), height: mix(p.height, q.height, t),
      })),
      grenades: blend(a.scene.grenades, b.scene.grenades, t, () => ({})),
      smokes: a.scene.smokes,
    };
  }

  private sides(players: readonly PlayerPose[]): { winner: PlayerPose; loser: PlayerPose } {
    const winner = players.find((p) => p.id === this.kill!.winner) ?? players[0]!;
    return { winner, loser: players.find((p) => p !== winner) ?? winner };
  }

  /** Direction from the winner to the loser. Undefined when they stand on the same spot. */
  private bearing(players: readonly PlayerPose[]): number | undefined {
    const { winner, loser } = this.sides(players);
    const [dx, dz] = [loser.x - winner.x, loser.z - winner.z];
    return Math.hypot(dx, dz) < 0.3 ? undefined : Math.atan2(-dx, -dz);
  }

  /** A seat behind a player, pulled in where a wall is in the way. */
  private place(p: PlayerPose, yaw: number, seat: Seat): Vec3 & { room: number } {
    const head = { x: p.x, y: p.y + p.height - 0.1, z: p.z };
    const offset = {
      x: Math.sin(yaw) * seat.back + Math.cos(yaw) * seat.right, y: seat.up, z: Math.cos(yaw) * seat.back - Math.sin(yaw) * seat.right,
    };
    const length = Math.hypot(offset.x, offset.y, offset.z);
    const dir = { x: offset.x / length, y: offset.y / length, z: offset.z / length };
    const room = Math.max(0.2, Math.min(length, rayWorld(head, dir, length + 0.25, this.walls) - 0.25));
    return { x: head.x + dir.x * room, y: head.y + dir.y * room, z: head.z + dir.z * room, room };
  }

  private camera(players: readonly PlayerPose[], dt: number): CameraPose {
    const { winner, loser } = this.sides(players);
    this.yaw = mixAngle(this.yaw, this.bearing(players) ?? this.yaw, 1 - Math.exp(-9 * dt));
    const { x, y, z } = this.place(winner, this.yaw, this.seat);
    const look = (p: PlayerPose, height: number) => {
      const [dx, dy, dz] = [p.x - x, p.y + height - y, p.z - z];
      return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
    };
    const [there, here] = [look(loser, 0.9), look(winner, 1.3)];
    // Someone far away would be too small to see.
    const zoom = 1 + Math.min(0.6, Math.max(0, distance(winner, loser) - 8) / 20);
    return { x, y, z, yaw: mixAngle(there.yaw, here.yaw, TURN), pitch: mix(there.pitch, here.pitch, TURN), roll: 0, zoom };
  }
}
