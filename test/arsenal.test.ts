import { describe, expect, test } from "vitest";
import { Button } from "../src/shared/buttons.ts";
import { resolveShots } from "../src/shared/combat.ts";
import { MAX_HP, STAND_HEIGHT } from "../src/shared/constants.ts";
import { launchRocket, SMOKE_RADIUS, smokeBetween, stepGrenade, stepRocket, throwGrenade, type GrenadeBody } from "../src/shared/grenade.ts";
import { armOf, freshLoadout, isScoped, stepPlayer, type Action, type SimState } from "../src/shared/player.ts";
import { Arm, armsFor, cleanLoadout, DEFAULT_LOADOUT, SCOPE_TICKS, Slot, SLOT_COUNT, WEAPONS, type Loadout } from "../src/shared/weapons.ts";
import { command, DT, FLOOR, makeBox, makePlayer } from "./helpers.ts";

const carrying = (loadout: Loadout, over: Partial<SimState> = {}) => makePlayer({ ...freshLoadout(loadout), grounded: true, ...over });
const withPrimary = (arm: number) => carrying([arm, Arm.PISTOL, Arm.KNIFE, Arm.GRENADE]);
const run = (s: SimState, buttons: number, ticks: number, slot: number = Slot.PRIMARY) => {
  const actions: Action[] = [];
  for (let i = 0; i < ticks; i++) { const a = stepPlayer(s, command({ buttons, slot }), DT, [FLOOR]); if (a) { actions.push(a); } }
  return actions;
};
const target = (z: number) => ({ x: 0, y: 0, z, height: STAND_HEIGHT });
const damageAt = (s: SimState, arm: number, distance: number, pitch = 0) => {
  const shots = Array.from({ length: 200 }, (_, i) =>
    resolveShots(s, 0, pitch, { kind: "gun", arm, seq: i + 1 }, target(-distance), [FLOOR]).reduce((sum, r) => sum + r.damage, 0));
  return shots.reduce((a, b) => a + b, 0) / shots.length;
};

describe("loadouts", () => {
  test("every slot offers a choice, and the standard weapons come first", () => {
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      expect(armsFor(slot).length).toBeGreaterThan(1);
      expect(armsFor(slot)[0]).toBe(DEFAULT_LOADOUT[slot]);
    }
  });

  test("a choice that does not fit its slot falls back to the standard weapon", () => {
    expect(cleanLoadout([Arm.SNIPER, Arm.SMG, Arm.HAMMER, Arm.SMOKE])).toEqual([Arm.SNIPER, Arm.SMG, Arm.HAMMER, Arm.SMOKE]);
    expect(cleanLoadout([Arm.GRENADE, Arm.RIFLE, 99, "9"])).toEqual(DEFAULT_LOADOUT);
    for (const bad of [null, undefined, 5, "abc", {}, [NaN]]) { expect(cleanLoadout(bad)).toEqual(DEFAULT_LOADOUT); }
  });

  test("number keys reach the chosen weapons", () => {
    const s = carrying([Arm.SHOTGUN, Arm.SMG, Arm.HAMMER, Arm.SMOKE]);
    const held = [0, 1, 2, 3].map((slot) => { run(s, 0, 1, slot); return armOf(s); });
    expect(held).toEqual([Arm.SHOTGUN, Arm.SMG, Arm.HAMMER, Arm.SMOKE]);
  });
});

describe("shotgun", () => {
  test("fires once per press and is strong only up close", () => {
    expect(run(withPrimary(Arm.SHOTGUN), Button.FIRE, 120)).toHaveLength(1);
    const s = withPrimary(Arm.SHOTGUN);
    expect(damageAt(s, Arm.SHOTGUN, 3, -0.2)).toBeGreaterThan(65);
    expect(damageAt(s, Arm.SHOTGUN, 10, -0.06)).toBeLessThan(65);
    expect(damageAt(s, Arm.SHOTGUN, 20, -0.03)).toBeLessThan(30);
  });
});

test("a shotgun never kills a healthy player in one shot, even with every pellet in the head", () => {
  const { damage, headMultiplier, pellets } = WEAPONS[Arm.SHOTGUN]!;
  expect(Math.round(damage * headMultiplier) * pellets).toBeLessThan(MAX_HP);
});

describe("sniper rifle", () => {
  const level = { kind: "gun", arm: Arm.SNIPER } as const;

  test("raising the scope takes time, and lowering it does not", () => {
    const s = withPrimary(Arm.SNIPER);
    run(s, Button.AIM, SCOPE_TICKS - 1);
    expect(isScoped(s)).toBe(false);
    run(s, Button.AIM, 1);
    expect(isScoped(s)).toBe(true);
    run(s, 0, 1);
    expect(s.scopeTicks).toBe(0);
  });

  test("is exact through the scope and wild from the hip", () => {
    const hip = withPrimary(Arm.SNIPER);
    const scoped = { ...hip, scopeTicks: SCOPE_TICKS };
    const hits = (s: SimState) => Array.from({ length: 100 }, (_, i) =>
      resolveShots(s, 0, 0, { ...level, seq: i + 1 }, target(-30), [FLOOR])[0]!.hit).filter(Boolean).length;
    expect(hits(scoped)).toBe(100);
    expect(hits(hip)).toBeLessThan(50);
  });

  test("a head shot kills, a body shot does not", () => {
    const s = { ...withPrimary(Arm.SNIPER), scopeTicks: SCOPE_TICKS };
    expect(resolveShots(s, 0, 0, { ...level, seq: 1 }, target(-10), [FLOOR])[0]!.damage).toBeGreaterThanOrEqual(100);
    expect(resolveShots(s, 0, -0.08, { ...level, seq: 1 }, target(-10), [FLOOR])[0]!.damage).toBe(80);
  });

  test("reloading and switching lower the scope, and other weapons have none", () => {
    const s = withPrimary(Arm.SNIPER);
    s.primaryAmmo = 2;
    run(s, Button.AIM, SCOPE_TICKS);
    run(s, Button.AIM | Button.RELOAD, 2);
    expect(s.scopeTicks).toBe(0);
    const rifle = makePlayer();
    run(rifle, Button.AIM, 60);
    expect(rifle.scopeTicks).toBe(0);
  });
});

describe("rocket launcher", () => {
  const fly = (r: GrenadeBody, foe: ReturnType<typeof target> | null, boxes = [FLOOR]) => {
    let ticks = 0;
    for (; r.fuse > 0; ticks++) { r = stepRocket(r, DT, foe, boxes); }
    return { ...r, ticks };
  };

  test("holds one rocket and reloads by itself", () => {
    const s = withPrimary(Arm.LAUNCHER);
    expect(run(s, Button.FIRE, 1)).toMatchObject([{ kind: "rocket", arm: Arm.LAUNCHER }]);
    expect(s.primaryAmmo).toBe(0);
    run(s, 0, WEAPONS[Arm.LAUNCHER]!.reloadTicks + 2);
    expect(s.primaryAmmo).toBe(1);
  });

  test("goes off on a wall, on the floor, and on the opponent, on the near side of each", () => {
    const s = makePlayer();
    const wall = fly(launchRocket(s, 0, 0), null, [FLOOR, makeBox(-5, 0, -11, 5, 5, -10)]);
    expect(wall.z).toBeGreaterThan(-10);
    expect(wall.z).toBeLessThan(-9.7);
    expect(fly(launchRocket(s, 0, -0.5), null).y).toBeGreaterThan(0);
    expect(fly(launchRocket(s, 0, 0), target(-10)).z).toBeGreaterThan(-9.5);
  });

  test("gives up after a few seconds in the open", () => {
    expect(fly(launchRocket(makePlayer(), 0, 1), null, []).ticks).toBeLessThanOrEqual(240);
  });
});

describe("submachine gun and hammer", () => {
  test("the SMG loses almost nothing by running, unlike the rifle", () => {
    const loss = (arm: number) => WEAPONS[arm]!.moveSpread / WEAPONS[arm]!.spread;
    expect(loss(Arm.SMG)).toBeLessThan(0.1);
    expect(loss(Arm.RIFLE)).toBeGreaterThan(1);
  });

  test("the hammer reaches further than the knife and swings half as often", () => {
    const s = makePlayer();
    const swing = (arm: number) => resolveShots(s, 0, 0, { kind: "melee", arm, seq: 1 }, target(-3.6), [FLOOR])[0]!.hit;
    expect([swing(Arm.KNIFE), swing(Arm.HAMMER)]).toEqual([false, true]);
    expect(WEAPONS[Arm.HAMMER]!.cooldownTicks).toBe(WEAPONS[Arm.KNIFE]!.cooldownTicks * 2);
  });
});

describe("smoke", () => {
  test("goes off sooner than a grenade", () => {
    const s = makePlayer();
    expect(throwGrenade(s, 0, 0, Arm.SMOKE).fuse).toBeLessThan(throwGrenade(s, 0, 0).fuse);
    expect(stepGrenade(throwGrenade(s, 0, 0, Arm.SMOKE), DT, [FLOOR]).z).toBeLessThan(0);
  });

  test("hides what is behind it or in it, and nothing else", () => {
    const eye = { x: 0, y: 1.6, z: 0 };
    const cloud = [{ x: 0, y: 0, z: -8 }];
    expect(smokeBetween(eye, { x: 0, y: 1, z: -16 }, cloud)).toBe(true);
    expect(smokeBetween(eye, { x: 0, y: 1, z: -8 }, cloud)).toBe(true);
    expect(smokeBetween(eye, { x: 0, y: 1, z: -4 }, cloud)).toBe(false);
    expect(smokeBetween(eye, { x: SMOKE_RADIUS * 3, y: 1, z: -16 }, cloud)).toBe(false);
    expect(smokeBetween(eye, { x: 0, y: 1, z: -16 }, [])).toBe(false);
  });
});
