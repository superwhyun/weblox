import { describe, expect, test } from "vitest";
import { ARENA, ARENA_HALF_X, ARENA_HALF_Z, SPAWNS } from "../src/shared/arena.ts";
import { absorbed, Armor } from "../src/shared/armor.ts";
import { Button, has } from "../src/shared/buttons.ts";
import { resolveShots, rocketDamage } from "../src/shared/combat.ts";
import { overlapsAny } from "../src/shared/collision.ts";
import { MAX_HP, PLAYER_HALF_WIDTH, STAND_HEIGHT } from "../src/shared/constants.ts";
import {
  launchRocket, ROCKET_BLAST_RADIUS, SELF_DAMAGE_SCALE, SMOKE_TICKS, stepGrenade, stepRocket, throwGrenade, type GrenadeBody,
} from "../src/shared/grenade.ts";
import { armedWith, stepPlayer, type SimState } from "../src/shared/player.ts";
import { blastCover, isCovered, isShieldUp, splitHit } from "../src/shared/shield.ts";
import type { Vec3 } from "../src/shared/vec.ts";
import { Arm, armsFor, DEFAULT_LOADOUT, HEAL_AMOUNT, Slot, WEAPONS, type Loadout } from "../src/shared/weapons.ts";
import { randomLoadout } from "../src/server/bot/loadouts.ts";
import { BotBrain, PATROL } from "../src/server/bot/BotBrain.ts";
import { NavGrid } from "../src/server/bot/NavGrid.ts";
import { SKILLS } from "../src/server/bot/skills.ts";
import type { BotLevel } from "../src/shared/bots.ts";
import { DT, makePlayer } from "./helpers.ts";

const nav = new NavGrid(ARENA, ARENA_HALF_X, ARENA_HALF_Z);
const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const brainFor = (level: BotLevel, seed = 5) => new BotBrain(SKILLS[level], nav, ARENA, seeded(seed));

/** One round between two bots with the real movement, weapon, rocket, and smoke rules. Grenades deal no damage here. */
function duel(levels: [BotLevel, BotLevel], seed: number, loadouts: [Loadout, Loadout] = [DEFAULT_LOADOUT, DEFAULT_LOADOUT]) {
  const bodies = [0, 1].map((i) => makePlayer({ ...SPAWNS[i as 0 | 1], ...armedWith(loadouts[i]!) })) as [SimState, SimState];
  const hp: [number, number] = [MAX_HP, MAX_HP];
  const hurt = (i: 0 | 1, damage: number, cover = 0) => {
    const { blocked, through } = splitHit(damage, cover, cover > 0 ? bodies[i].secondaryAmmo : 0);
    if (blocked > 0) { bodies[i].secondaryAmmo -= blocked; used.add(Arm.SHIELD); }
    if (through <= 0) { return; }
    hp[i] -= absorbed(through, bodies[i].armor);
    Object.assign(bodies[i], { hurt: true, healing: 0 });
  };
  const brains = levels.map((l, i) => {
    const b = brainFor(l, seed * 2 + i + 1);
    b.startRound(SPAWNS[i as 0 | 1].yaw, SPAWNS[(1 - i) as 0 | 1]);
    return b;
  });
  const used = new Set<number>();
  const yaws = [SPAWNS[0].yaw, SPAWNS[1].yaw];
  let flying: { arm: number; owner: 0 | 1; body: GrenadeBody }[] = [];
  let smokes: (Vec3 & { ticks: number })[] = [];
  for (let tick = 0; tick < 90 * 60; tick++) {
    for (const i of [0, 1] as const) {
      const other = bodies[(1 - i) as 0 | 1];
      const foe = { ...other, yaw: yaws[1 - i]!, shielded: isShieldUp(other) };
      const cmd = brains[i]!.think(bodies[i], foe, smokes, hp[i]);
      yaws[i] = cmd.yaw;
      const action = stepPlayer(bodies[i], cmd, DT, ARENA);
      if (!action) { continue; }
      used.add(action.arm);
      if (action.kind === "grenade") { flying.push({ arm: action.arm, owner: i, body: throwGrenade(bodies[i], cmd.yaw, cmd.pitch, action.arm, action.fuse) }); continue; }
      if (action.kind === "heal") { hp[i] = Math.min(MAX_HP, hp[i] + HEAL_AMOUNT); bodies[i].hurt = hp[i] < MAX_HP; continue; }
      brains[1 - i]!.hear(bodies[i]);
      if (action.kind === "rocket") { flying.push({ arm: action.arm, owner: i, body: launchRocket(bodies[i], cmd.yaw, cmd.pitch) }); continue; }
      const shots = resolveShots(bodies[i], cmd.yaw, cmd.pitch, action, foe, ARENA);
      hurt((1 - i) as 0 | 1, shots.reduce((sum, r) => sum + r.damage, 0), shots.some((r) => r.blocked) ? 1 : 0);
    }
    flying = flying.map((f) => ({ ...f, body: f.arm === Arm.LAUNCHER ? stepRocket(f.body, DT, bodies[(1 - f.owner) as 0 | 1], ARENA) : stepGrenade(f.body, DT, ARENA) }));
    for (const { arm, owner, body } of flying.filter((f) => f.body.fuse <= 0)) {
      if (arm === Arm.SMOKE) { smokes.push({ x: body.x, y: body.y, z: body.z, ticks: SMOKE_TICKS }); }
      if (arm !== Arm.LAUNCHER) { continue; }
      for (const i of [0, 1] as const) {
        hurt(i, rocketDamage(body, bodies[i], body.direct === true && i !== owner, WEAPONS[arm]!, ROCKET_BLAST_RADIUS, ARENA) * (i === owner ? SELF_DAMAGE_SCALE : 1),
          blastCover({ ...bodies[i], yaw: yaws[i]!, shielded: isShieldUp(bodies[i]) }, body));
      }
    }
    flying = flying.filter((f) => f.body.fuse > 0);
    smokes = smokes.map((s) => ({ ...s, ticks: s.ticks - 1 })).filter((s) => s.ticks > 0);
    if (hp[0] <= 0 || hp[1] <= 0) { return { winner: hp[0] > hp[1] ? 0 : 1, seconds: tick / 60, used }; }
  }
  return { winner: -1, seconds: 90, used };
}

describe("finding a way", () => {
  test("every patrol point can be reached from both spawns and back", () => {
    for (const from of SPAWNS) {
      for (const to of PATROL) {
        const path = nav.findPath(from, to);
        expect(path, `${from.x} to ${to.x},${to.z}`).not.toBeNull();
        expect(path!.at(-1)!.y).toBeCloseTo(to.y, 5);
        expect(nav.findPath(to, from)).not.toBeNull();
      }
    }
  });

  // Regression: a player shooting from on top of a crate used to crash the bot.
  test.each([
    ["a crate", { x: -9, y: 1.2, z: -7 }], ["the spawn shield", { x: -14.6, y: 3, z: 0 }],
    ["the crate on the balcony", { x: 5, y: 4.2, z: 14 }],
  ])("a shot heard from on top of %s brings the bot close to it", (_name, at) => {
    const body = makePlayer({ ...SPAWNS[1] });
    const brain = brainFor("normal");
    brain.startRound(SPAWNS[1].yaw, SPAWNS[0]);
    brain.hear(at);
    let closest = Infinity;
    for (let i = 0; i < 600; i++) {
      stepPlayer(body, brain.think(body, null), DT, ARENA);
      closest = Math.min(closest, Math.hypot(body.x - at.x, body.z - at.z));
    }
    expect(closest).toBeLessThan(3);
  });

  test("there is a route toward every place a player can stand, and from it", () => {
    for (let x = -21.5; x <= 21.5; x += 0.5) {
      for (let z = -14.5; z <= 14.5; z += 0.5) {
        for (const y of [0, ...new Set(ARENA.map((b) => b.max.y))]) {
          const spot = { x, y, z };
          const standing = !overlapsAny(spot, PLAYER_HALF_WIDTH, STAND_HEIGHT, ARENA)
            && overlapsAny({ x, y: y - 0.01, z }, PLAYER_HALF_WIDTH, STAND_HEIGHT, ARENA);
          if (!standing) { continue; }
          if (!nav.findPath(SPAWNS[0], spot) || !nav.findPath(spot, SPAWNS[0])) { throw new Error(`no route: ${x},${y},${z}`); }
        }
      }
    }
  });

  test("a bot climbs to the balcony and crosses the bridge over the lane", () => {
    const body = makePlayer({ ...SPAWNS[0] });
    const brain = brainFor("easy");
    brain.startRound(SPAWNS[0].yaw, { x: 0, y: 3, z: 7.3 });
    let onBridge = false;
    for (let i = 0; i < 900; i++) {
      stepPlayer(body, brain.think(body, null), DT, ARENA);
      onBridge ||= body.grounded && Math.abs(body.y - 3) < 0.01 && Math.abs(body.x) < 1.2 && Math.abs(body.z - 7.3) < 2;
    }
    expect(onBridge).toBe(true);
  });
});

describe("fighting fairly", () => {
  const facing = () => {
    const body = makePlayer({ x: -19, z: 4 });
    const brain = brainFor("normal");
    brain.startRound(0, SPAWNS[1]);
    return { body, brain, foe: makePlayer({ x: -19, z: -4 }) };
  };

  test("waits out its reaction time before shooting", () => {
    const { body, brain, foe } = facing();
    let first = -1;
    for (let i = 0; i < 120 && first < 0; i++) { if (has(brain.think(body, foe).buttons, Button.FIRE)) { first = i; } }
    expect(first).toBeGreaterThanOrEqual(SKILLS.normal.reactionTicks - 1);
    expect(first).toBeLessThan(90);
  });

  test("does not notice someone behind it until it hears a shot", () => {
    const { body, brain, foe } = facing();
    brain.startRound(Math.PI, { x: -19, y: 0, z: 12 });
    const still = { ...body };
    for (let i = 0; i < 20; i++) { expect(has(brain.think(still, foe).buttons, Button.FIRE)).toBe(false); }
    brain.hear(foe);
    let fired = false;
    for (let i = 0; i < 180; i++) { fired ||= has(brain.think(still, foe).buttons, Button.FIRE); }
    expect(fired).toBe(true);
  });

  test("never shoots at a dead opponent or through a wall", () => {
    const { body, brain, foe } = facing();
    const through = { ...foe, x: SPAWNS[1].x, z: 0 };
    for (let i = 0; i < 120; i++) {
      expect(has(brain.think(body, { ...foe, alive: false }).buttons, Button.FIRE)).toBe(false);
    }
    const blocked = makePlayer({ ...SPAWNS[0] });
    for (let i = 0; i < 60; i++) { expect(has(brain.think(blocked, through).buttons, Button.FIRE)).toBe(false); }
  });

  test("uses the knife up close and the pistol when the rifle is empty", () => {
    const { body, brain, foe } = facing();
    expect(brain.think(body, { ...foe, z: 2.5 }).slot).toBe(Slot.MELEE);
    expect(brain.think({ ...body, primaryAmmo: 0 }, foe).slot).toBe(Slot.SECONDARY);
  });
});

describe("difficulty", () => {
  const ROUNDS = 40;
  const play = (levels: [BotLevel, BotLevel]) => Array.from({ length: ROUNDS }, (_, i) => duel(levels, i + 1));

  test.each([["normal", "easy"], ["hard", "normal"]] as [BotLevel, BotLevel][])("%s beats %s most of the time", (strong, weak) => {
    const rounds = play([strong, weak]);
    const wins = rounds.filter((r) => r.winner === 0).length;
    const average = rounds.reduce((sum, r) => sum + r.seconds, 0) / ROUNDS;
    console.log(`${strong} vs ${weak}: ${wins}/${ROUNDS} wins, ${average.toFixed(1)} s, undecided ${rounds.filter((r) => r.winner < 0).length}`);
    expect(wins).toBeGreaterThan(ROUNDS * 0.65);
    expect(average).toBeLessThan(45);
  });
});

describe("the whole arsenal", () => {
  const ROUNDS = 40;
  const standard = DEFAULT_LOADOUT;
  const kits: [string, Loadout][] = [
    ...armsFor(Slot.PRIMARY).map((arm): [string, Loadout] => [WEAPONS[arm]!.label, [arm, standard[1], standard[2], standard[3]]]),
    ["기관단총", [Arm.RIFLE, Arm.SMG, Arm.KNIFE, Arm.GRENADE]],
    ["방패", [Arm.RIFLE, Arm.SHIELD, Arm.KNIFE, Arm.GRENADE]],
    ["산탄총, 방패, 망치", [Arm.SHOTGUN, Arm.SHIELD, Arm.HAMMER, Arm.GRENADE]],
    ["회복 키트", [Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.MEDKIT]],
    ["경량 방어구", [Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.GRENADE, Armor.LIGHT]],
    ["중량 방어구", [Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.GRENADE, Armor.HEAVY]],
    ["돌진검", [Arm.RIFLE, Arm.PISTOL, Arm.KATANA, Arm.GRENADE]],
    ["로켓 발사기, 기관단총, 망치, 연막탄", [Arm.LAUNCHER, Arm.SMG, Arm.HAMMER, Arm.SMOKE]],
  ];

  test.each(kits)("a bot with %s holds its own against the standard kit", (label, kit) => {
    const rounds = Array.from({ length: ROUNDS }, (_, i) => (i % 2
      ? duel(["normal", "normal"], i + 1, [kit, standard])
      : (({ winner, ...rest }) => ({ ...rest, winner: winner < 0 ? winner : 1 - winner }))(duel(["normal", "normal"], i + 1, [standard, kit]))));
    const wins = rounds.filter((r) => r.winner === 0).length;
    const seconds = rounds.reduce((sum, r) => sum + r.seconds, 0) / ROUNDS;
    console.log(`${label}: ${wins}/${ROUNDS} wins, ${seconds.toFixed(1)} s, undecided ${rounds.filter((r) => r.winner < 0).length}`);
    expect(rounds.some((r) => r.used.has(kit[0]))).toBe(true);
    expect(wins).toBeGreaterThan(ROUNDS * 0.15);
    expect(wins).toBeLessThan(ROUNDS * 0.85);
    expect(seconds).toBeLessThan(45);
  });

  test("random kits use every gun and throwable, and the better bot still wins", () => {
    const random = seeded(3);
    const rounds = Array.from({ length: ROUNDS * 2 }, (_, i) => duel(["hard", "easy"], i + 1, [randomLoadout(random), randomLoadout(random)]));
    const used = new Set(rounds.flatMap((r) => [...r.used]));
    console.log(`hard vs easy, random kits: ${rounds.filter((r) => r.winner === 0).length}/${rounds.length}`);
    expect([...used].sort((a, b) => a - b)).toEqual(expect.arrayContaining([Slot.PRIMARY, Slot.SECONDARY, Slot.UTILITY].flatMap(armsFor).filter((arm) => arm !== Arm.SMOKE)));
    expect(rounds.filter((r) => r.winner === 0).length).toBeGreaterThan(rounds.length * 0.65);
  });

  test("dashes in with the katana now and then", () => {
    let dashes = 0;
    let strikes = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const brain = brainFor("hard", seed);
      brain.startRound(0, SPAWNS[1]);
      const body = makePlayer({ x: -19, z: 4, ...armedWith([Arm.RIFLE, Arm.PISTOL, Arm.KATANA, Arm.GRENADE]) });
      const foe = makePlayer({ x: -19, z: -1 });
      for (let i = 0; i < 180; i++) {
        const before = body.dashTicks;
        const action = stepPlayer(body, brain.think(body, foe), DT, ARENA);
        if (body.dashTicks > before) { dashes++; }
        if (action?.arm === Arm.KATANA) { strikes++; }
      }
    }
    expect(dashes).toBeGreaterThan(3);
    expect(strikes).toBeGreaterThan(3);
  });

  test("picks the weapon that suits the distance", () => {
    const choice = (loadout: Loadout, gap: number) => {
      const brain = brainFor("normal");
      brain.startRound(0, SPAWNS[1]);
      return brain.think(makePlayer({ x: -19, z: 4, ...armedWith(loadout) }), makePlayer({ x: -19, z: 4 - gap })).slot;
    };
    expect(choice([Arm.RIFLE, Arm.PISTOL, Arm.HAMMER, Arm.GRENADE], 2.6)).toBe(Slot.MELEE);
    expect(choice([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.GRENADE], 2.6)).toBe(Slot.PRIMARY);
    expect(choice([Arm.LAUNCHER, Arm.SMG, Arm.KNIFE, Arm.GRENADE], 3)).toBe(Slot.SECONDARY);
    expect(choice([Arm.LAUNCHER, Arm.SMG, Arm.KNIFE, Arm.GRENADE], 9)).toBe(Slot.PRIMARY);
    expect(choice([Arm.SHOTGUN, Arm.PISTOL, Arm.KNIFE, Arm.GRENADE], 1.5)).toBe(Slot.PRIMARY);
    expect(choice([Arm.SHOTGUN, Arm.PISTOL, Arm.KNIFE, Arm.GRENADE], 15)).toBe(Slot.SECONDARY);
  });

  test("with a shield, closes in behind it or reloads, but never waits behind it out of reach", () => {
    const choice = (loadout: Loadout, gap: number, over: Partial<SimState> = {}) => {
      const brain = brainFor("normal");
      brain.startRound(0, SPAWNS[1]);
      return brain.think(makePlayer({ x: -19, z: 4, ...armedWith(loadout), ...over }), makePlayer({ x: -19, z: 4 - gap })).slot;
    };
    const rifle: Loadout = [Arm.RIFLE, Arm.SHIELD, Arm.KNIFE, Arm.GRENADE];
    expect(choice(rifle, 8)).toBe(Slot.PRIMARY);
    expect(choice(rifle, 5, { primaryAmmo: 0 })).toBe(Slot.SECONDARY);
    expect(choice(rifle, 5, { primaryAmmo: 0, secondaryAmmo: 0 })).toBe(Slot.PRIMARY);
    expect(choice(rifle, 14, { primaryAmmo: 0 })).toBe(Slot.PRIMARY);
    expect(choice([Arm.SHOTGUN, Arm.SHIELD, Arm.KNIFE, Arm.GRENADE], 15)).toBe(Slot.SECONDARY);
    expect(choice([Arm.LAUNCHER, Arm.SHIELD, Arm.KNIFE, Arm.GRENADE], 4)).toBe(Slot.PRIMARY);
  });

  test("walks around a raised shield until it can hit from the side", () => {
    const flanked = (shielded: boolean) => Array.from({ length: 10 }, (_, seed) => {
      const brain = brainFor("normal", seed + 1);
      brain.startRound(0, SPAWNS[1]);
      const body = makePlayer({ x: -19, z: 3 });
      const foe = { ...makePlayer({ x: -19, z: -3 }), yaw: Math.PI, shielded };
      for (let i = 0; i < 240; i++) {
        stepPlayer(body, brain.think(body, foe), DT, ARENA);
        if (!isCovered({ ...foe, shielded: true }, body)) { return true; }
      }
      return false;
    }).filter(Boolean).length;
    expect(flanked(true)).toBeGreaterThanOrEqual(9);
    expect(flanked(false)).toBeLessThan(flanked(true));
  });

  test("covers an empty main weapon with smoke, and heals only once it has lost sight", () => {
    const brain = brainFor("normal");
    brain.startRound(0, SPAWNS[1]);
    const smoker = makePlayer({ x: -19, z: 4, ...armedWith([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.SMOKE]), primaryAmmo: 0 });
    const foe = makePlayer({ x: -19, z: -6 });
    let thrown = false;
    for (let i = 0; i < 120; i++) { thrown ||= stepPlayer(smoker, brain.think(smoker, foe), DT, ARENA)?.arm === Arm.SMOKE; }
    expect(thrown).toBe(true);

    const medic = brainFor("easy");
    medic.startRound(0, SPAWNS[1]);
    const body = makePlayer({ x: -19, z: 4, ...armedWith([Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.MEDKIT]), hurt: true });
    for (let i = 0; i < 60; i++) { expect(medic.think(body, foe, [], 30).slot).not.toBe(Slot.UTILITY); }
    let healed = false;
    for (let i = 0; i < 240; i++) { healed ||= stepPlayer(body, medic.think(body, null, [], 30), DT, ARENA)?.kind === "heal"; }
    expect(healed).toBe(true);
  });

  test("stabs with the knife when it is behind someone, and slashes otherwise", () => {
    const attack = (yaw: number) => {
      const brain = brainFor("hard");
      brain.startRound(0, SPAWNS[1]);
      const body = makePlayer({ x: -19, z: 4, slot: Slot.MELEE });
      for (let i = 0; i < 120; i++) {
        const { buttons } = brain.think(body, { ...makePlayer({ x: -19, z: 2.4 }), yaw });
        if (buttons & (Button.FIRE | Button.AIM)) { return buttons & (Button.FIRE | Button.AIM); }
      }
      return 0;
    };
    expect(attack(0)).toBe(Button.AIM);
    expect(attack(Math.PI)).toBe(Button.FIRE);
  });

  test("holds a grenade so that it goes off soon after landing", () => {
    const brain = brainFor("normal");
    brain.startRound(0, SPAWNS[1]);
    const body = makePlayer({ x: -19, z: 6 });
    const foe = makePlayer({ x: -19, z: -5 });
    for (let i = 0; i < 10; i++) { brain.think(body, foe); }
    let fuse = -1;
    for (let i = 0; i < 300 && fuse < 0; i++) {
      const cmd = brain.think(body, { ...foe, alive: false });
      fuse = stepPlayer(body, cmd, DT, ARENA)?.fuse ?? -1;
    }
    expect(fuse).toBeGreaterThan(30);
    expect(fuse).toBeLessThan(110);
  });

  test("loses sight of someone behind smoke, and finds them again once it clears", () => {
    const body = makePlayer({ x: -19, z: 4 });
    const foe = makePlayer({ x: -19, z: -4 });
    const fires = (smokes: Vec3[]) => {
      const brain = brainFor("normal");
      brain.startRound(0, SPAWNS[1]);
      let shots = 0;
      for (let i = 0; i < 90; i++) { if (has(brain.think(body, foe, smokes).buttons, Button.FIRE)) { shots++; } }
      return shots;
    };
    expect(fires([{ x: -19, y: 0, z: 0 }])).toBe(0);
    expect(fires([])).toBeGreaterThan(0);
  });
});
