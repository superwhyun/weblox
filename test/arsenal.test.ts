import { describe, expect, test } from "vitest";
import { absorbed, Armor } from "../src/shared/armor.ts";
import { Button } from "../src/shared/buttons.ts";
import { resolveShots, rocketDamage } from "../src/shared/combat.ts";
import { MAX_HP, STAND_HEIGHT, WALK_SPEED } from "../src/shared/constants.ts";
import { launchRocket, ROCKET_BLAST_RADIUS, SMOKE_RADIUS, smokeBetween, stepGrenade, stepRocket, throwGrenade, type GrenadeBody } from "../src/shared/grenade.ts";
import { armOf, freshLoadout, isScoped, stepPlayer, type Action, type SimState } from "../src/shared/player.ts";
import { Arm, armsFor, cleanLoadout, DASH_COOLDOWN_TICKS, DASH_TICKS, DEFAULT_LOADOUT, GRENADE_FUSE_TICKS, HEAL_TICKS, SCOPE_TICKS, Slot, SLOT_COUNT, WEAPONS, type Loadout } from "../src/shared/weapons.ts";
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
    expect(cleanLoadout([Arm.SNIPER, Arm.SMG, Arm.HAMMER, Arm.SMOKE])).toEqual([Arm.SNIPER, Arm.SMG, Arm.HAMMER, Arm.SMOKE, Armor.NONE]);
    expect(cleanLoadout([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.MEDKIT, Armor.HEAVY])).toEqual([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.MEDKIT, Armor.HEAVY]);
    expect(cleanLoadout([Arm.GRENADE, Arm.RIFLE, 99, "9", 7])).toEqual(DEFAULT_LOADOUT);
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
    expect(damageAt(s, Arm.SHOTGUN, 3, -0.2)).toBeGreaterThan(40);
    expect(damageAt(s, Arm.SHOTGUN, 10, -0.06)).toBeLessThan(40);
    expect(damageAt(s, Arm.SHOTGUN, 20, -0.03)).toBeLessThan(18);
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
    expect(resolveShots(s, 0, 0, { ...level, seq: 1 }, target(-10), [FLOOR])[0]!.damage).toBeGreaterThanOrEqual(MAX_HP);
    expect(resolveShots(s, 0, -0.08, { ...level, seq: 1 }, target(-10), [FLOOR])[0]!.damage).toBe(80);
  });

  test("reloading and switching lower the scope", () => {
    const s = withPrimary(Arm.SNIPER);
    s.primaryAmmo = 2;
    run(s, Button.AIM, SCOPE_TICKS);
    run(s, Button.AIM | Button.RELOAD, 2);
    expect(s.scopeTicks).toBe(0);
    run(s, Button.AIM, WEAPONS[Arm.SNIPER]!.reloadTicks + SCOPE_TICKS);
    expect(isScoped(s)).toBe(true);
    run(s, Button.AIM, 1, Slot.MELEE);
    expect(s.scopeTicks).toBe(0);
  });

  test("every weapon that fires has a sight, blades and grenades have none", () => {
    for (const w of WEAPONS) { expect(w.zoom > 1, w.label).toBe(w.kind === "gun" || w.kind === "rocket"); }
  });

  test("the sight of another gun magnifies but does not change its spread", () => {
    const rifle = makePlayer();
    const aimed = { ...rifle, scopeTicks: SCOPE_TICKS };
    const end = (s: SimState) => resolveShots(s, 0, 0, { kind: "gun", arm: Arm.RIFLE, seq: 7 }, null, [FLOOR])[0]!.to;
    run(rifle, Button.AIM, SCOPE_TICKS);
    expect(isScoped(rifle)).toBe(true);
    expect(end(aimed)).toEqual(end(makePlayer()));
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

  test("a direct hit deals 100, anything else in the blast 50, and nothing behind a wall", () => {
    const spec = WEAPONS[Arm.LAUNCHER]!;
    const at = (z: number, direct = false, boxes = [FLOOR]) => rocketDamage({ x: 0, y: 1, z: 0 }, target(z), direct, spec, ROCKET_BLAST_RADIUS, boxes);
    expect([at(-0.6, true), at(-1), at(-5.8), at(-6.2)]).toEqual([100, 50, 50, 0]);
    expect(at(-4, false, [FLOOR, makeBox(-5, 0, -3, 5, 4, -2)])).toBe(0);
    const flown = fly(launchRocket(makePlayer(), 0, 0), target(-10));
    expect(flown.direct).toBe(true);
    expect(fly(launchRocket(makePlayer(), 0, 0), null, [FLOOR, makeBox(-5, 0, -11, 5, 5, -10)]).direct).toBeUndefined();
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

  test("the right button stabs with the knife at the pace of a slash, and F stabs too", () => {
    const s = makePlayer({ slot: Slot.MELEE });
    const stabs = run(s, Button.AIM, 100, Slot.MELEE);
    expect(stabs.every((a) => a.stab)).toBe(true);
    expect(stabs).toHaveLength(run(makePlayer({ slot: Slot.MELEE }), Button.FIRE, 100, Slot.MELEE).length);
    expect(run(makePlayer(), Button.QUICK_MELEE, 1)[0]!.stab).toBe(true);
    expect(run(makePlayer({ slot: Slot.MELEE }), Button.FIRE, 1, Slot.MELEE)[0]!.stab).toBeUndefined();
    expect(run(carrying([Arm.RIFLE, Arm.PISTOL, Arm.HAMMER, Arm.GRENADE]), Button.QUICK_MELEE, 1)[0]!.stab).toBeUndefined();
    expect(run(carrying([Arm.RIFLE, Arm.PISTOL, Arm.HAMMER, Arm.GRENADE], { slot: Slot.MELEE }), Button.AIM, 60, Slot.MELEE)).toHaveLength(0);
  });

  test("the hammer reaches further than the knife and swings half as often", () => {
    const s = makePlayer();
    const swing = (arm: number) => resolveShots(s, 0, 0, { kind: "melee", arm, seq: 1 }, target(-3.6), [FLOOR])[0]!.hit;
    expect([swing(Arm.KNIFE), swing(Arm.HAMMER)]).toEqual([false, true]);
    expect(WEAPONS[Arm.HAMMER]!.cooldownTicks).toBe(WEAPONS[Arm.KNIFE]!.cooldownTicks * 2);
  });
});

describe("katana", () => {
  const ready = () => carrying([Arm.RIFLE, Arm.PISTOL, Arm.KATANA, Arm.GRENADE], { slot: Slot.MELEE });
  const speed = (s: SimState) => Math.hypot(s.vx, s.vz);

  test("one right click dashes a few metres ahead and leaves no extra speed", () => {
    const s = ready();
    run(s, Button.AIM, DASH_TICKS + 1, Slot.MELEE);
    expect(s.z).toBeLessThan(-4);
    expect(s.z).toBeGreaterThan(-5);
    expect(speed(s)).toBeLessThanOrEqual(WALK_SPEED);
  });

  test("goes where the player looks, and looking down on the ground does not shorten it", () => {
    const dash = (pitch: number, over: Partial<SimState> = {}) => {
      const s = { ...ready(), ...over };
      for (let i = 0; i <= DASH_TICKS; i++) { stepPlayer(s, command({ buttons: Button.AIM, slot: Slot.MELEE, pitch }), DT, [FLOOR]); }
      return s;
    };
    expect(dash(Math.PI / 4).y).toBeGreaterThan(2.8);
    expect(dash(1.5).y).toBeGreaterThan(4);
    expect(dash(1.5).vy).toBeLessThanOrEqual(0);
    expect(dash(-1).z).toBeCloseTo(dash(0).z, 5);
    expect(dash(-1, { y: 5, grounded: false }).y).toBeLessThan(2);
  });

  test("holding the button gives one dash, and the next has to wait", () => {
    const s = ready();
    run(s, Button.AIM, DASH_COOLDOWN_TICKS + 30, Slot.MELEE);
    expect(s.z).toBeGreaterThan(-6);
    const rested = { ...s };
    run(s, 0, 1, Slot.MELEE);
    run(s, Button.AIM, 5, Slot.MELEE);
    expect(s.z).toBeLessThan(rested.z - 1);
    run(s, 0, 20, Slot.MELEE);
    const waiting = s.z;
    run(s, Button.AIM, 10, Slot.MELEE);
    expect(s.z).toBeCloseTo(waiting, 1);
  });

  test("stops at a wall, can strike on the way, and needs the katana in hand", () => {
    const wall = makeBox(-5, 0, -2, 5, 4, -1.7);
    const s = ready();
    let strikes = 0;
    for (let i = 0; i < DASH_TICKS; i++) { if (stepPlayer(s, command({ buttons: Button.AIM | Button.FIRE, slot: Slot.MELEE }), DT, [FLOOR, wall])) { strikes++; } }
    expect(s.z).toBeCloseTo(-1.3, 3);
    expect(strikes).toBe(1);
    const armed = carrying([Arm.RIFLE, Arm.PISTOL, Arm.KATANA, Arm.GRENADE]);
    run(armed, Button.AIM, 10);
    expect(armed.z).toBe(0);
    const frozen = { ...ready(), frozen: true };
    run(frozen, Button.AIM, 10, Slot.MELEE);
    expect(frozen.z).toBe(0);
  });
});

describe("first-aid kit", () => {
  const wounded = () => carrying([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.MEDKIT], { slot: Slot.UTILITY, hurt: true });

  test("one press heals once after the full time, and it can be used twice", () => {
    const s = wounded();
    expect(run(s, Button.FIRE, 1, Slot.UTILITY)).toHaveLength(0);
    expect(run(s, 0, HEAL_TICKS - 2, Slot.UTILITY)).toHaveLength(0);
    expect(run(s, 0, 1, Slot.UTILITY)).toMatchObject([{ kind: "heal", arm: Arm.MEDKIT }]);
    expect(s).toMatchObject({ utilities: 1, healing: 0 });
    run(s, 0, 40, Slot.UTILITY);
    expect(run(s, Button.FIRE, HEAL_TICKS, Slot.UTILITY)).toHaveLength(1);
    run(s, 0, 40, Slot.UTILITY);
    expect(run(s, Button.FIRE, HEAL_TICKS * 2, Slot.UTILITY)).toHaveLength(0);
  });

  test("does nothing at full HP, and changing weapons stops it without using it up", () => {
    const healthy = { ...wounded(), hurt: false };
    expect(run(healthy, Button.FIRE, HEAL_TICKS * 2, Slot.UTILITY)).toHaveLength(0);
    const s = wounded();
    run(s, Button.FIRE, 60, Slot.UTILITY);
    expect(s.healing).toBeGreaterThan(0.3);
    run(s, 0, 1, Slot.PRIMARY);
    expect(s).toMatchObject({ healing: 0, utilities: 2 });
  });
});

describe("armour", () => {
  const walk = (armor: number) => { const s = makePlayer({ armor }); run(s, Button.FORWARD, 60); return Math.hypot(s.vx, s.vz); };
  const slide = (armor: number) => { const s = makePlayer({ armor }); run(s, Button.FORWARD, 30); run(s, Button.FORWARD | Button.SLIDE, 1); return Math.hypot(s.vx, s.vz); };

  test("without armour, movement and damage are exactly as before", () => {
    expect(walk(Armor.NONE)).toBe(WALK_SPEED);
    for (let damage = 0; damage <= 160; damage++) { expect(absorbed(damage, Armor.NONE)).toBe(damage); }
  });

  test("more protection costs more speed, on foot and in a slide", () => {
    for (const speed of [walk, slide]) {
      expect(speed(Armor.LIGHT)).toBeLessThan(speed(Armor.NONE));
      expect(speed(Armor.HEAVY)).toBeLessThan(speed(Armor.LIGHT));
    }
    expect(absorbed(50, Armor.HEAVY)).toBeLessThan(absorbed(50, Armor.LIGHT));
    expect(absorbed(50, Armor.LIGHT)).toBeLessThan(50);
    expect([absorbed(1, Armor.HEAVY), absorbed(0, Armor.HEAVY), absorbed(20, 99)]).toEqual([1, 0, 20]);
  });
});

describe("grenade fuse", () => {
  const holder = () => makePlayer({ slot: Slot.UTILITY });

  test("burns in the hand: two seconds held leaves one second in the air", () => {
    const s = holder();
    expect(run(s, Button.FIRE, 120, Slot.UTILITY)).toHaveLength(0);
    const [thrown] = run(s, 0, 1, Slot.UTILITY);
    expect(thrown).toMatchObject({ kind: "grenade", arm: Arm.GRENADE, fuse: GRENADE_FUSE_TICKS - 120 });
    expect(throwGrenade(s, 0, 0, Arm.GRENADE, thrown!.fuse).fuse).toBe(60);
  });

  test("leaves the hand with nothing left when it is never let go", () => {
    const s = holder();
    expect(run(s, Button.FIRE, GRENADE_FUSE_TICKS, Slot.UTILITY)).toHaveLength(0);
    expect(run(s, Button.FIRE, 1, Slot.UTILITY)).toMatchObject([{ fuse: 0 }]);
    expect(s).toMatchObject({ utilities: 0, cookTicks: 0 });
  });

  test("a live grenade cannot be put away, and freezing disarms it", () => {
    const s = holder();
    run(s, Button.FIRE, 30, Slot.UTILITY);
    run(s, Button.FIRE | Button.QUICK_MELEE, 5, Slot.PRIMARY);
    expect(s).toMatchObject({ slot: Slot.UTILITY, cookTicks: 35 });
    expect(run(s, 0, 1, Slot.PRIMARY)).toHaveLength(1);
    run(s, 0, 1, Slot.PRIMARY);
    expect(s.slot).toBe(Slot.PRIMARY);
    const frozen = holder();
    run(frozen, Button.FIRE, 30, Slot.UTILITY);
    frozen.frozen = true;
    expect(run(frozen, 0, 1, Slot.UTILITY)).toHaveLength(0);
    expect(frozen).toMatchObject({ cookTicks: 0, utilities: 1 });
  });
});

describe("quick keys", () => {
  test("F strikes with the melee weapon and gives the gun back after its cooldown", () => {
    const s = carrying([Arm.RIFLE, Arm.PISTOL, Arm.HAMMER, Arm.GRENADE]);
    expect(run(s, Button.QUICK_MELEE, 1)).toMatchObject([{ kind: "melee", arm: Arm.HAMMER }]);
    expect([armOf(s), s.slot]).toEqual([Arm.HAMMER, Slot.PRIMARY]);
    const cooldown = WEAPONS[Arm.HAMMER]!.cooldownTicks;
    expect(run(s, Button.FIRE, cooldown - 1)).toHaveLength(0);
    expect(run(s, Button.FIRE, 1)).toMatchObject([{ kind: "gun", arm: Arm.RIFLE }]);
  });

  test("F is no faster than the melee weapon itself, and waits for the cooldown of the gun", () => {
    const held = run(makePlayer(), Button.QUICK_MELEE, 200).length;
    expect(held).toBe(run(makePlayer({ slot: Slot.MELEE }), Button.FIRE, 200, Slot.MELEE).length);
    const s = withPrimary(Arm.SNIPER);
    run(s, Button.FIRE, 1);
    expect(run(s, Button.QUICK_MELEE, 1)).toHaveLength(0);
    // The tap is remembered until the gun is ready.
    expect(run(s, 0, WEAPONS[Arm.SNIPER]!.cooldownTicks)).toMatchObject([{ kind: "melee" }]);
  });

  test("F stops a reload", () => {
    const s = makePlayer({ primaryAmmo: 5 });
    run(s, Button.RELOAD, 2);
    run(s, Button.QUICK_MELEE, 1);
    run(s, 0, 200);
    expect(s).toMatchObject({ primaryAmmo: 5, reloadTicks: 0 });
  });

  test("G throws a grenade by the same fuse and returns to the gun", () => {
    const s = makePlayer();
    run(s, Button.QUICK_UTILITY, 90);
    expect(armOf(s)).toBe(Arm.GRENADE);
    expect(run(s, 0, 1)).toMatchObject([{ kind: "grenade", fuse: GRENADE_FUSE_TICKS - 90 }]);
    run(s, 0, 40);
    expect([armOf(s), s.utilities]).toEqual([Arm.RIFLE, 0]);
    expect(run(s, Button.QUICK_UTILITY, 60)).toHaveLength(0);
    expect(armOf(s)).toBe(Arm.RIFLE);
  });

  test("G throws smoke at once, and only one first-aid kit per press", () => {
    const smoker = carrying([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.SMOKE]);
    expect(run(smoker, Button.QUICK_UTILITY, 1)).toMatchObject([{ arm: Arm.SMOKE }]);
    const medic = carrying([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.MEDKIT], { hurt: true });
    expect(run(medic, Button.QUICK_UTILITY, HEAL_TICKS * 3)).toMatchObject([{ kind: "heal" }]);
    expect([armOf(medic), medic.utilities]).toEqual([Arm.RIFLE, 1]);
    run(medic, 0, 1);
    run(medic, Button.QUICK_UTILITY, 30);
    expect(medic.healing).toBeGreaterThan(0);
    expect(run(medic, Button.FIRE, 2)).toMatchObject([{ arm: Arm.RIFLE }]);
    expect(medic).toMatchObject({ healing: 0, utilities: 1 });
  });

  test("F and the right button dash with a gun in hand, in either order, once per press", () => {
    for (const first of [Button.QUICK_MELEE, Button.AIM]) {
      const s = carrying([Arm.RIFLE, Arm.PISTOL, Arm.KATANA, Arm.GRENADE]);
      run(s, first, 5);
      expect(s.z).toBe(0);
      run(s, Button.QUICK_MELEE | Button.AIM, DASH_COOLDOWN_TICKS + 30);
      expect(s.z).toBeLessThan(-4);
      expect(s.z).toBeGreaterThan(-5);
      expect(s.scopeTicks).toBe(0);
      run(s, 0, 60);
      expect(armOf(s)).toBe(Arm.RIFLE);
    }
  });

  test("F with another blade, or the sight held while drawing the katana, is not a dash", () => {
    const hammer = carrying([Arm.RIFLE, Arm.PISTOL, Arm.HAMMER, Arm.GRENADE]);
    run(hammer, Button.QUICK_MELEE | Button.AIM, 10);
    expect(hammer.z).toBe(0);
    const s = carrying([Arm.RIFLE, Arm.PISTOL, Arm.KATANA, Arm.GRENADE]);
    run(s, Button.AIM, 20);
    run(s, Button.AIM, 20, Slot.MELEE);
    expect(s.z).toBe(0);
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
