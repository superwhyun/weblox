import { boot, type ColyseusTestServer } from "@colyseus/testing";
import type { Room as SdkRoom } from "@colyseus/sdk";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import appConfig from "../src/server/app.config.ts";
import type { DuelRoom } from "../src/server/DuelRoom.ts";
import { advanceMatch, startMatch } from "../src/shared/match.ts";
import { absorbed, Armor } from "../src/shared/armor.ts";
import { Button } from "../src/shared/buttons.ts";
import { MAX_HP, ROOM_NAME, WALK_SPEED } from "../src/shared/constants.ts";
import type { PlayerInput } from "../src/shared/schema.ts";
import { Arm, Slot } from "../src/shared/weapons.ts";

let colyseus: ColyseusTestServer<any>;
beforeAll(async () => { colyseus = await boot(appConfig as any, 2599); });
afterAll(async () => { await colyseus.shutdown(); });
beforeEach(async () => { await colyseus.cleanup(); });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, check: () => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) { throw new Error(`timed out: ${what}`); } await sleep(10); }
}

async function setup(players = 2) {
  const room = (await colyseus.createRoom(ROOM_NAME, {})) as unknown as DuelRoom;
  const clients: SdkRoom<any, any>[] = [];
  for (let i = 0; i < players; i++) {
    const c = await colyseus.connectTo(room as any, { name: `P${i}` });
    c.reconnection.minUptime = 0;
    for (const type of ["shot", "hit", "hurt", "explosion"]) { c.onMessage(type, () => {}); }
    clients.push(c);
  }
  return { room, clients, player: (i: number) => room.state.players.get(clients[i]!.sessionId)! };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

function send(ctx: Ctx, i: number, data: Partial<PlayerInput>, times = 1) {
  const input = ctx.clients[i]!.input<PlayerInput>({ mode: "reliable" });
  Object.assign(input.data, { buttons: 0, yaw: 0, pitch: 0, slot: 0 }, data);
  for (let n = 0; n < times; n++) { input.send(); }
}

/** Skips the countdown and stands the players face to face in the open. */
async function goLive(ctx: Ctx) {
  await until("countdown", () => ctx.room.state.phase === "countdown");
  (ctx.room as any).match = { ...(ctx.room as any).match, ticksLeft: 1 };
  await until("live", () => ctx.room.state.phase === "live");
  ctx.player(0).assign({ x: -19, y: 0, z: 4 });
  ctx.player(1).assign({ x: -19, y: 0, z: -4 });
  await sleep(120);
}

describe("DuelRoom", () => {
  test("is invite-only, seats two, and starts when both are in", async () => {
    const ctx = await setup(1);
    expect(ctx.room.state.phase).toBe("waiting");
    await expect(colyseus.sdk.join(ROOM_NAME)).rejects.toThrow();
    await colyseus.connectTo(ctx.room as never);
    await until("countdown", () => ctx.room.state.phase === "countdown");
    await expect(colyseus.sdk.joinById(ctx.room.roomId)).rejects.toThrow();
    expect(ctx.player(0).frozen).toBe(true);
    expect([...ctx.room.state.players.values()].map((p) => p.team).sort()).toEqual([0, 1]);
  });

  test("flooding inputs does not make a player faster", async () => {
    const ctx = await setup(1);
    await sleep(100);
    const startZ = ctx.player(0).z;
    const began = Date.now();
    for (let i = 0; i < 6; i++) { send(ctx, 0, { buttons: Button.FORWARD }, 30); await sleep(50); }
    await sleep(50);
    const seconds = (Date.now() - began) / 1000;
    const moved = startZ - ctx.player(0).z;
    expect(moved).toBeGreaterThan(0.5);
    expect(moved).toBeLessThan(WALK_SPEED * (seconds + 0.35));
  });

  test("bad input values are made safe", async () => {
    const ctx = await setup(1);
    send(ctx, 0, { yaw: NaN, pitch: 99, slot: 200, buttons: Button.FORWARD }, 3);
    await sleep(150);
    const p = ctx.player(0);
    expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
    expect(p.pitch).toBeLessThan(Math.PI / 2);
    expect(p.slot).toBe(Slot.UTILITY);
  });

  test("a hit costs HP, a kill wins the round", async () => {
    const ctx = await setup();
    await goLive(ctx);
    const hits: any[] = [];
    ctx.clients[0]!.onMessage("hit", (m: any) => hits.push(m));
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("damage", () => ctx.player(1).hp === MAX_HP - 17);
    ctx.player(1).hp = 5;
    await sleep(150);
    send(ctx, 0, { pitch: -0.1 }, 8);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("round end", () => ctx.room.state.phase === "roundEnd");
    expect(ctx.player(1).alive).toBe(false);
    expect([ctx.room.state.score0, ctx.room.state.score1]).toEqual([1, 0]);
    await until("hit messages", () => hits.length === 2);
    expect(hits[1].killed).toBe(true);
  });

  test("shots hit where the shooter saw the target, not where it is now", async () => {
    const ctx = await setup();
    await goLive(ctx);
    const view = (ctx.room as any).rewind;
    const original = view.lastSeenBy.bind(view);
    // Pretend the shooter is looking 150 ms into the past, before the target dodged.
    view.lastSeenBy = () => view.at((ctx.room as any).clock.elapsedTime - 150);
    ctx.player(1).x = -15;
    await sleep(60);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("rewound hit", () => ctx.player(1).hp < MAX_HP, 1500);
    view.lastSeenBy = original;
  });

  test("a stab in the back is judged by where the victim was looking on the attacker's screen", async () => {
    const ctx = await setup();
    await goLive(ctx);
    ctx.player(1).assign({ z: 2, yaw: 0 });
    await sleep(300);
    const view = (ctx.room as any).rewind;
    const original = view.lastSeenBy.bind(view);
    view.lastSeenBy = () => view.at((ctx.room as any).clock.elapsedTime - 150);
    send(ctx, 0, { slot: Slot.MELEE }, 15);
    await sleep(50);
    // The victim turns round at the last moment.
    ctx.player(1).yaw = Math.PI;
    await sleep(40);
    send(ctx, 0, { slot: Slot.MELEE, buttons: Button.AIM, pitch: -0.1 });
    await until("the kill", () => !ctx.player(1).alive, 1500);
    view.lastSeenBy = original;
  });

  test("a grenade flies, explodes, and hurts", async () => {
    const ctx = await setup();
    await goLive(ctx);
    send(ctx, 0, { slot: Slot.UTILITY }, 15);
    await sleep(50);
    send(ctx, 0, { slot: Slot.UTILITY, buttons: Button.FIRE, pitch: -0.5 });
    send(ctx, 0, { slot: Slot.UTILITY, pitch: -0.5 });
    await until("grenade", () => ctx.room.state.grenades.size === 1);
    await until("explosion", () => ctx.room.state.grenades.size === 0);
    expect(ctx.player(1).hp).toBeLessThan(MAX_HP);
  });

  test("weapons change at once before the fight, and from the next round during it", async () => {
    const ctx = await setup();
    await until("countdown", () => ctx.room.state.phase === "countdown");
    ctx.clients[0]!.send("loadout", [Arm.SHOTGUN, Arm.SMG, Arm.HAMMER, Arm.SMOKE]);
    await until("shotgun", () => ctx.player(0).primary === Arm.SHOTGUN);
    expect(ctx.player(0)).toMatchObject({ secondary: Arm.SMG, melee: Arm.HAMMER, utility: Arm.SMOKE, primaryAmmo: 6, secondaryAmmo: 24 });
    expect(ctx.player(1).primary).toBe(Arm.RIFLE);

    await goLive(ctx);
    ctx.clients[0]!.send("loadout", [Arm.SNIPER, "nonsense"]);
    await sleep(100);
    expect(ctx.player(0).primary).toBe(Arm.SHOTGUN);
    ctx.player(1).assign({ hp: 0, alive: false });
    await until("round end", () => ctx.room.state.phase === "roundEnd");
    (ctx.room as any).match = { ...(ctx.room as any).match, ticksLeft: 1 };
    await until("next round", () => ctx.room.state.phase === "countdown");
    expect(ctx.player(0)).toMatchObject({ primary: Arm.SNIPER, secondary: Arm.PISTOL, primaryAmmo: 5 });
  });

  test("shotgun pellets add up to one hit", async () => {
    const ctx = await setup();
    ctx.clients[0]!.send("loadout", [Arm.SHOTGUN]);
    await goLive(ctx);
    const hits: any[] = [];
    const shots: any[] = [];
    ctx.clients[0]!.onMessage("hit", (m: any) => hits.push(m));
    ctx.clients[1]!.onMessage("shot", (m: any) => shots.push(m));
    ctx.player(1).z = 1;
    await sleep(120);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.2 });
    await until("hit", () => hits.length > 0 && shots.length > 0);
    expect(hits).toHaveLength(1);
    expect(hits[0].damage).toBeGreaterThan(30);
    expect(ctx.player(1).hp).toBe(Math.max(0, MAX_HP - hits[0].damage));
    expect(shots[0]).toMatchObject({ arm: Arm.SHOTGUN });
    expect(shots[0].to).toHaveLength(8);
  });

  test("a grenade held too long goes off in the hand and hurts its owner", async () => {
    const ctx = await setup();
    await goLive(ctx);
    ctx.player(1).z = -12;
    for (let i = 0; i < 20; i++) { send(ctx, 0, { buttons: Button.QUICK_UTILITY }, 10); await sleep(160); }
    await until("own blast", () => ctx.player(0).hp < MAX_HP);
    expect(ctx.player(0).hp).toBeGreaterThan(0);
    expect(ctx.player(1).hp).toBe(MAX_HP);
    expect(ctx.player(0)).toMatchObject({ utilities: 0, cookTicks: 0, slot: Slot.PRIMARY });
  });

  test("someone killed with a live grenade in the hand drops it, and the next round starts clean", async () => {
    const ctx = await setup();
    await goLive(ctx);
    send(ctx, 1, { buttons: Button.QUICK_UTILITY }, 10);
    await until("live grenade", () => ctx.player(1).cookTicks > 0);
    ctx.player(1).hp = 5;
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("drop", () => !ctx.player(1).alive && ctx.room.state.grenades.size === 1);
    expect(ctx.player(1).cookTicks).toBe(0);
    await until("explosion", () => ctx.room.state.grenades.size === 0);
    expect(ctx.player(0).hp).toBe(MAX_HP);
    await until("next round", () => ctx.room.state.phase === "countdown");
    expect(ctx.player(1)).toMatchObject({ alive: true, utilities: 1, quick: 0 });
  });

  test("a rocket hurts the opponent, and its owner when fired at the floor", async () => {
    const ctx = await setup();
    ctx.clients[0]!.send("loadout", [Arm.LAUNCHER]);
    await goLive(ctx);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("rocket", () => ctx.room.state.grenades.size === 1);
    expect([...ctx.room.state.grenades.values()][0]!.arm).toBe(Arm.LAUNCHER);
    await until("damage", () => ctx.player(1).hp === MAX_HP - 100);
    expect(ctx.player(0).hp).toBe(MAX_HP);
    send(ctx, 0, {}, 15);
    ctx.player(0).assign({ primaryAmmo: 1, reloadTicks: 0, cooldown: 0, triggerLatch: false });
    await sleep(150);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -1.5 });
    await until("own blast", () => ctx.player(0).hp < MAX_HP);
    expect(ctx.player(0).hp).toBe(MAX_HP - 25);
  });

  test("smoke stays for a while, hurts nobody, and is gone in the next round", async () => {
    const ctx = await setup();
    ctx.clients[0]!.send("loadout", [Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.SMOKE]);
    await goLive(ctx);
    send(ctx, 0, { slot: Slot.UTILITY }, 15);
    await sleep(50);
    send(ctx, 0, { slot: Slot.UTILITY, buttons: Button.FIRE, pitch: -0.5 });
    await until("smoke", () => ctx.room.state.smokes.size === 1);
    expect(ctx.player(1).hp).toBe(MAX_HP);
    const ticks = (ctx.room as any).smokeTicks as Map<string, number>;
    for (const key of ticks.keys()) { ticks.set(key, 2); }
    await until("clear air", () => ctx.room.state.smokes.size === 0);
  });

  test("a first-aid kit gives HP back, and a hit interrupts it", async () => {
    const ctx = await setup();
    ctx.clients[1]!.send("loadout", [Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.MEDKIT, Armor.HEAVY]);
    await goLive(ctx);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("damage through armour", () => ctx.player(1).hp === MAX_HP - absorbed(17, Armor.HEAVY));
    ctx.player(1).hp = 50;
    const patient = async (ticks: number, buttons = 0) => {
      for (let left = ticks; left > 0; left -= 6) { send(ctx, 1, { slot: Slot.UTILITY, buttons }, Math.min(6, left)); await sleep(100); }
    };
    await patient(18);
    await patient(30, Button.FIRE);
    expect(ctx.player(1).healing).toBeGreaterThan(0.1);
    send(ctx, 0, {}, 8);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("interruption", () => ctx.player(1).healing === 0);
    expect(ctx.player(1).utilities).toBe(2);
    const hp = ctx.player(1).hp;
    await patient(6);
    await patient(160, Button.FIRE);
    await until("healed", () => ctx.player(1).hp === hp + 40);
    expect(ctx.player(1).utilities).toBe(1);
  });

  test("a raised shield takes the damage until it breaks, and the rest goes through", async () => {
    const ctx = await setup();
    ctx.clients[1]!.send("loadout", [Arm.RIFLE, Arm.SHIELD, Arm.KNIFE, Arm.GRENADE]);
    await goLive(ctx);
    const [hits, hurts]: [any[], any[]] = [[], []];
    ctx.clients[0]!.onMessage("hit", (m: any) => hits.push(m));
    ctx.clients[1]!.onMessage("hurt", (m: any) => hurts.push(m));
    send(ctx, 1, { slot: Slot.SECONDARY, yaw: Math.PI }, 20);
    await until("shield up", () => ctx.player(1).slot === Slot.SECONDARY && ctx.player(1).cooldown === 0);
    // The shooter has to see the turn first, because shots are judged by what was on their screen.
    await sleep(200);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("block", () => ctx.player(1).secondaryAmmo === 103);
    expect(ctx.player(1)).toMatchObject({ hp: MAX_HP, hurt: false });
    ctx.player(1).secondaryAmmo = 7;
    send(ctx, 0, { pitch: -0.1 }, 8);
    send(ctx, 0, { buttons: Button.FIRE, pitch: -0.1 });
    await until("break", () => ctx.player(1).secondaryAmmo === 0);
    expect(ctx.player(1).hp).toBe(MAX_HP - 10);
    await until("messages", () => hits.length === 2 && hurts.length === 2);
    expect(hits.map((m) => [m.damage, m.blocked, m.broke])).toEqual([[0, 17, false], [10, 7, true]]);
    expect(hurts.map((m) => [m.damage, m.blocked, m.broke])).toEqual([[0, 17, false], [10, 7, true]]);
  });

  test("leaving hands the match over, then the room reopens", async () => {
    const ctx = await setup();
    await goLive(ctx);
    await ctx.clients[1]!.leave();
    await until("forfeit", () => ctx.room.state.phase === "matchEnd");
    expect(ctx.room.state).toMatchObject({ winner: ctx.player(0).team, forfeit: true });
    (ctx.room as any).match = { ...(ctx.room as any).match, ticksLeft: 1 };
    await until("waiting", () => ctx.room.state.phase === "waiting");
  });

  test("a rematch needs both votes", async () => {
    const ctx = await setup();
    await goLive(ctx);
    (ctx.room as any).setMatch({ ...(ctx.room as any).match, phase: "matchEnd", scores: [5, 2], winner: 0 });
    ctx.clients[0]!.send("rematch");
    await until("vote", () => ctx.player(0).rematch);
    expect(ctx.room.state.phase).toBe("matchEnd");
    ctx.clients[1]!.send("rematch");
    await until("restart", () => ctx.room.state.phase === "countdown");
    expect([ctx.room.state.score0, ctx.room.state.round]).toEqual([0, 1]);
  });

  test("a dropped player keeps the seat", async () => {
    const ctx = await setup();
    await goLive(ctx);
    const id = ctx.clients[1]!.sessionId;
    (ctx.clients[1] as any).connection.close(4010);
    await until("drop", () => ctx.room.state.players.get(id)?.connected === false);
    await until("return", () => ctx.room.state.players.get(id)?.connected === true);
    expect(ctx.room.state.phase).toBe("live");
  });

  test("against the computer: waits for the player, fights, and accepts a rematch", async () => {
    const client = await colyseus.sdk.create(ROOM_NAME, { name: "P", bot: "hard" });
    for (const type of ["shot", "hit", "hurt", "explosion"]) { client.onMessage(type, () => {}); }
    const room = colyseus.getRoomById(client.roomId) as unknown as DuelRoom;
    const bot = room.state.players.get("bot")!;
    const me = room.state.players.get(client.sessionId)!;
    expect(bot.name).toBe("AI 어려움");
    expect([bot.team, me.team]).toEqual([0, 1]);

    await sleep(150);
    expect(room.state.phase).toBe("waiting");
    client.send("pause", false);
    await until("countdown", () => room.state.phase === "countdown");
    (room as any).match = { ...(room as any).match, ticksLeft: 1 };
    await until("live", () => room.state.phase === "live");
    bot.assign({ x: -19, y: 0, z: 4 });
    me.assign({ x: -19, y: 0, z: -4 });

    client.send("pause", true);
    await sleep(100);
    const frozenAt = [bot.x, bot.z, me.hp];
    await sleep(300);
    expect([bot.x, bot.z, me.hp]).toEqual(frozenAt);

    client.send("pause", false);
    (room as any).brain.hear(me);
    await until("the bot kills an idle player", () => room.state.phase === "roundEnd");
    expect(me.alive).toBe(false);
    expect(room.state.score0).toBe(1);

    (room as any).setMatch({ ...(room as any).match, phase: "matchEnd", scores: [5, 2], winner: 0 });
    client.send("rematch");
    await until("restart", () => room.state.phase === "countdown");
  });

  test("minutes of jumping, shooting, and getting hit never break the bot", async () => {
    const client = await colyseus.sdk.create(ROOM_NAME, { name: "P", bot: "hard" });
    for (const type of ["shot", "hit", "hurt", "explosion"]) { client.onMessage(type, () => {}); }
    const room = colyseus.getRoomById(client.roomId) as any;
    const me = room.state.players.get(client.sessionId)!;
    const bot = room.state.players.get("bot")!;
    let seed = 11;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const seen = { hurtMe: 0, hurtBot: 0, unreachable: 0, unreachableInAir: 0 };
    const hear = room.brain.hear.bind(room.brain);
    room.brain.hear = (at: any) => {
      const end = room.brain.nav.findPath(bot, at).at(-1);
      if (Math.hypot(end.x - at.x, end.z - at.z) > 0.8) { seen.unreachable++; if (!me.grounded) { seen.unreachableInAir++; } }
      hear(at);
    };
    // The room stays paused, so its own timer leaves the match alone while this loop plays it.
    let buttons = 0;
    for (let tick = 0; tick < 60 * 60 * 5; tick++) {
      if (tick % 15 === 0) { buttons = Math.floor(random() * 64) | Button.FORWARD | (random() < 0.5 ? Button.JUMP : 0); }
      const before = [me.hp, bot.hp];
      const yaw = Math.atan2(-(bot.x - me.x), -(bot.z - me.z)) + (random() - 0.5) * 0.1;
      room.act(client.sessionId, me, { buttons: buttons | (tick % 90 < 20 ? Button.FIRE : 0), yaw, pitch: 0, slot: 0 }, 1 / 60);
      room.stepBot(1 / 60);
      room.stepGrenades(1 / 60);
      room.applyHits();
      // Regression: hearing a shot once turned the bot's position into NaN.
      if (![bot.x, bot.y, bot.z, bot.yaw, bot.pitch].every(Number.isFinite)) { throw new Error(`bot is nowhere at tick ${tick}`); }
      if (me.hp < before[0]!) { seen.hurtMe++; }
      if (bot.hp < before[1]!) { seen.hurtBot++; }
      room.setMatch(advanceMatch(room.match, room.seats()));
      if (room.match.phase === "matchEnd") { room.setMatch(startMatch()); }
    }
    expect(seen.hurtMe).toBeGreaterThan(20);
    expect(seen.hurtBot).toBeGreaterThan(0);
    expect(seen.unreachable).toBeGreaterThan(0);
  });

  test("an unknown difficulty gives a normal room, and people cannot pause each other", async () => {
    const ctx = await setup();
    expect(ctx.room.state.players.has("bot")).toBe(false);
    ctx.clients[0]!.send("pause", true);
    await until("countdown", () => ctx.room.state.phase === "countdown");
    await sleep(100);
    expect((ctx.room as any).paused).toBe(false);
  });
});
