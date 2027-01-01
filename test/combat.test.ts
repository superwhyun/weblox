import { describe, expect, test } from "vitest";
import { ARENA, SPAWNS } from "../src/shared/arena.ts";
import { overlapsAny, rayBox, rayWorld } from "../src/shared/collision.ts";
import { blastDamage, resolveShot } from "../src/shared/combat.ts";
import { PLAYER_HALF_WIDTH, STAND_HEIGHT } from "../src/shared/constants.ts";
import { stepGrenade, throwGrenade } from "../src/shared/grenade.ts";
import { eyeOf } from "../src/shared/player.ts";
import { Arm, WEAPONS } from "../src/shared/weapons.ts";
import { DT, FLOOR, makeBox, makePlayer } from "./helpers.ts";

const target = (z: number, height = STAND_HEIGHT) => ({ x: 0, y: 0, z, height });
const gun = { kind: "gun", arm: Arm.PISTOL, seq: 1 } as const;
const knife = { kind: "melee", arm: Arm.KNIFE, seq: 1 } as const;
const shooter = makePlayer();

describe("shots", () => {
  test("a level shot hits the head of a standing target for extra damage", () => {
    const shot = resolveShot(shooter, 0, 0, gun, target(-10), [FLOOR]);
    expect(shot).toMatchObject({ hit: true, head: true, damage: Math.round(28 * 1.8) });
    expect(shot.to.z).toBeCloseTo(-9.75, 1);
  });

  test("aiming lower hits the body", () => {
    const shot = resolveShot(shooter, 0, -0.06, gun, target(-10), [FLOOR]);
    expect(shot).toMatchObject({ hit: true, head: false, damage: 28 });
  });

  test("the same level shot passes over a sliding target", () => {
    expect(resolveShot(shooter, 0, 0, gun, target(-10, 1.1), [FLOOR]).hit).toBe(false);
  });

  test("a wall in between blocks the shot", () => {
    const shot = resolveShot(shooter, 0, 0, gun, target(-10), [FLOOR, makeBox(-2, 0, -6, 2, 3, -5)]);
    expect(shot.hit).toBe(false);
    expect(shot.to.z).toBeCloseTo(-5, 1);
  });

  test("shooting the other way, or at nobody, misses", () => {
    expect(resolveShot(shooter, Math.PI, 0, gun, target(-10), [FLOOR]).hit).toBe(false);
    expect(resolveShot(shooter, 0, 0, gun, null, [FLOOR]).hit).toBe(false);
  });

  test("the knife reaches close targets only", () => {
    expect(resolveShot(shooter, 0, 0, knife, target(-2), [FLOOR])).toMatchObject({ hit: true, damage: 40 });
    expect(resolveShot(shooter, 0, 0, knife, target(-5), [FLOOR]).hit).toBe(false);
  });

  test("a stab is deadly from behind only, and a slash never is", () => {
    const stab = { ...knife, stab: true } as const;
    // The shooter stands at the origin and looks along -Z. Yaw 0 means the target looks the same way, showing its back.
    const at = (yaw: number, action: typeof knife | typeof stab = stab) =>
      resolveShot(shooter, 0, 0, action, { ...target(-2), yaw }, [FLOOR]).damage;
    const degrees = (d: number) => (d / 180) * Math.PI;
    for (const d of [0, 55, -55, 360, -360]) { expect(at(degrees(d)), `${d}`).toBe(150); }
    for (const d of [65, -65, 90, 180, -180]) { expect(at(degrees(d)), `${d}`).toBe(40); }
    expect(at(0, knife)).toBe(40);
    expect(resolveShot(shooter, 0, 0, stab, target(-2), [FLOOR]).damage).toBe(40);
    expect(resolveShot(shooter, 0, 0, { ...stab, arm: Arm.HAMMER }, { ...target(-2), yaw: 0 }, [FLOOR]).damage).toBe(80);
  });

  test("a ray parallel to a face misses a box it does not enter", () => {
    const b = makeBox(1, 0, -5, 2, 2, -4);
    expect(rayBox({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, b.min, b.max)).toBe(Infinity);
  });
});

describe("grenades", () => {
  test("bounces, stays in the arena, and burns down its fuse", () => {
    let g = throwGrenade(makePlayer({ ...SPAWNS[0] }), SPAWNS[0].yaw, 0.2);
    const fuse = g.fuse;
    for (let i = 0; i < fuse; i++) { g = stepGrenade(g, DT, ARENA); }
    expect(g.fuse).toBe(0);
    expect(g.y).toBeGreaterThanOrEqual(0);
    expect(Math.abs(g.x)).toBeLessThan(22);
  });

  test("damage falls off with distance and is blocked by walls", () => {
    const at = { x: 0, y: 0.5, z: 0 };
    const near = blastDamage(at, target(-1), 6, 95, [FLOOR]);
    const far = blastDamage(at, target(-4), 6, 95, [FLOOR]);
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
    expect(blastDamage(at, target(-7), 6, 95, [FLOOR])).toBe(0);
    expect(blastDamage(at, target(-4), 6, 95, [FLOOR, makeBox(-5, 0, -3, 5, 4, -2)])).toBe(0);
  });
});

describe("arena", () => {
  test("spawns are clear and cannot see each other", () => {
    for (const s of SPAWNS) { expect(overlapsAny(s, PLAYER_HALF_WIDTH, STAND_HEIGHT, ARENA)).toBe(false); }
    const eye = eyeOf(makePlayer({ ...SPAWNS[0] }));
    expect(rayWorld(eye, { x: 1, y: 0, z: 0 }, 100, ARENA)).toBeLessThan(10);
  });

  test("every weapon has a cooldown", () => {
    for (const w of WEAPONS) { expect(w.cooldownTicks).toBeGreaterThan(0); }
  });
});
