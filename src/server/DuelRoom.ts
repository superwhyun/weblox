import { Room, type Client, type StepContext } from "colyseus";
import { absorbed } from "../shared/armor.ts";
import { ARENA, ARENA_HALF_X, ARENA_HALF_Z, SPAWNS } from "../shared/arena.ts";
import { BOT_ID, BOT_LABELS, isBotLevel, type BotLevel } from "../shared/bots.ts";
import { ALL_BUTTONS } from "../shared/buttons.ts";
import { blastDamage, resolveShots, rocketDamage, type ShotResult, type TargetPose } from "../shared/combat.ts";
import { MAX_HP, MAX_REWIND_MS, PATCH_MS, RECONNECT_SECONDS, TICK_RATE } from "../shared/constants.ts";
import {
  BLAST_RADIUS, dropGrenade, launchRocket, ROCKET_BLAST_RADIUS, SELF_DAMAGE_SCALE, SMOKE_TICKS, stepGrenade, stepRocket, throwGrenade, type GrenadeBody,
} from "../shared/grenade.ts";
import {
  advanceMatch, forfeitTo, isContested, matchWinner, newMatch, startMatch, type Match, type Seats, type Team,
} from "../shared/match.ts";
import type { ServerMessages } from "../shared/messages.ts";
import { armedWith, freshLoadout, stepPlayer, type Action, type Command } from "../shared/player.ts";
import { DuelState, Grenade, Player, PlayerInput, Smoke } from "../shared/schema.ts";
import { cleanWantedSkin, skinCode, skinFor, type OwnedSkins, type WantedSkin } from "../shared/skins.ts";
import { blastCover, isShieldUp, splitHit } from "../shared/shield.ts";
import type { Vec3 } from "../shared/vec.ts";
import { Arm, cleanLoadout, HEAL_AMOUNT, SLOT_COUNT, WEAPONS, type Loadout } from "../shared/weapons.ts";
import { RankedSeats } from "./accounts/RankedSeats.ts";
import { accounts } from "./accounts/store.ts";
import { BotBrain } from "./bot/BotBrain.ts";
import { randomLoadout } from "./bot/loadouts.ts";
import { NavGrid } from "./bot/NavGrid.ts";
import { SKILLS } from "./bot/skills.ts";
import { InputBudget } from "./InputBudget.ts";
import { cleanName } from "./names.ts";
import { walletSkins } from "./skins/store.ts";

const MAX_PITCH = Math.PI / 2 - 0.01;
const TAU = Math.PI * 2;
/** Input runs at 60 messages a second. The rest is headroom for bursts after a stall. */
const MAX_MESSAGES_PER_SECOND = 200;

interface PendingHit { attackerId: string; victimId: string; damage: number; head: boolean; at: Vec3; from: Vec3; /** Share that the shield of the victim takes. */ cover: number; }
interface LiveGrenade { ownerId: string; arm: number; body: GrenadeBody; }

/** Built once, because the map never changes. */
const NAV = new NavGrid(ARENA, ARENA_HALF_X, ARENA_HALF_Z);

/** Pellets that hit together count as one hit. They come from one place, so a shield stops all or none. */
const combined = (hits: readonly ShotResult[]) => ({
  damage: hits.reduce((sum, h) => sum + h.damage, 0), head: hits.some((h) => h.head), at: hits[0]!.to, from: hits[0]!.from,
  cover: hits[0]!.blocked ? 1 : 0,
});

/** Plain values, because spreading a synchronised player copies nothing. */
const poseOf = (p: Player) =>
  ({ x: p.x, y: p.y, z: p.z, vx: p.vx, vz: p.vz, height: p.height, yaw: p.yaw, alive: p.alive, shielded: isShieldUp(p) });

const finite = (v: number): number => (Number.isFinite(v) ? v : 0);

export class DuelRoom extends Room<{ state: DuelState; input: PlayerInput }> {
  maxClients = 2;
  patchRate = PATCH_MS;
  maxMessagesPerSecond = MAX_MESSAGES_PER_SECOND;
  state = new DuelState();

  inputs = this.defineInput(PlayerInput, {
    bufferMaxSize: 64,
    sanitize: (f) => {
      f.buttons &= ALL_BUTTONS;
      f.slot = Math.min(f.slot, SLOT_COUNT - 1);
      f.yaw = finite(f.yaw) % TAU;
      f.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, finite(f.pitch)));
    },
  });
  rewind = this.allowRewindState({ maxRewindMs: MAX_REWIND_MS });

  private match: Match = newMatch();
  private readonly budgets = new Map<string, InputBudget>();
  private readonly flying = new Map<string, LiveGrenade>();
  /** Ticks left for every cloud of smoke. */
  private readonly smokeTicks = new Map<string, number>();
  /** What each player wants to carry, from the next round on. */
  private readonly loadouts = new Map<string, Loadout>();
  /** Wallets of the players who have one, the skins found in them, and what each player picked. */
  private readonly wallets = new Map<string, string>();
  private readonly ownedSkins = new Map<string, OwnedSkins>();
  private readonly wantedSkins = new Map<string, WantedSkin>();
  private readonly ranked = new RankedSeats(accounts);
  /** Set when the server closes the room, so that nobody is charged with leaving. */
  private closing = false;
  private pendingHits: PendingHit[] = [];
  private nextGrenadeId = 0;
  private brain: BotBrain | null = null;
  /** Only games against the computer can pause. They wait until the player is ready. */
  private paused = false;

  messages = {
    rematch: (client: Client) => this.voteRematch(client.sessionId),
    loadout: (client: Client, wanted: unknown) => this.chooseLoadout(client.sessionId, cleanLoadout(wanted)),
    skin: (client: Client, wanted: unknown) => {
      this.wantedSkins.set(client.sessionId, cleanWantedSkin(wanted));
      this.dress(client.sessionId);
    },
    pause: (_client: Client, on: unknown) => { this.paused = this.brain !== null && on === true; },
  };

  async onCreate(options?: { bot?: unknown }) {
    this.rewind.attachAll(this.state.players, { fields: ["x", "y", "z", "height"] });
    // Held instead of blended, because halfway between 359 and 1 degrees is not 180.
    this.rewind.attachAll(this.state.players, { fields: ["yaw"], interpolate: "step" });
    this.setFixedTimestep((ctx) => this.step(ctx), TICK_RATE);
    if (isBotLevel(options?.bot)) { this.addBot(options.bot); }
    // Only people holding the invite link can get in.
    await this.setPrivate(true);
  }

  onJoin(client: Client, options?: { name?: unknown; token?: unknown }) {
    const account = accounts.findByToken(options?.token);
    const { team } = this.seat(client.sessionId, account?.name ?? cleanName(options?.name));
    this.ranked.join(client.sessionId, team as Team, account);
    this.budgets.set(client.sessionId, new InputBudget());
    const wallet = account && accounts.walletOf(account.id);
    if (wallet) { this.wallets.set(client.sessionId, wallet); void this.checkSkins(client.sessionId, wallet); }
  }

  private addBot(level: BotLevel) {
    this.maxClients = 1;
    this.paused = true;
    this.ranked.playAgainst(level);
    this.brain = new BotBrain(SKILLS[level], NAV, ARENA);
    this.seat(BOT_ID, `AI ${BOT_LABELS[level]}`);
  }

  private seat(id: string, name: string): Player {
    const taken = [...this.state.players.values()].map((p) => p.team);
    const player = new Player();
    player.name = name;
    player.team = taken.includes(0) ? 1 : 0;
    this.state.players.set(id, player);
    this.respawn(id, player);
    return player;
  }

  onDrop(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) { player.connected = false; }
    this.paused = this.brain !== null;
    // The outcome arrives through onReconnect or onLeave. This rejects only when the room is closing.
    this.allowReconnection(client, RECONNECT_SECONDS).catch(() => {});
  }

  onReconnect(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) { player.connected = true; }
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.budgets.delete(client.sessionId);
    this.loadouts.delete(client.sessionId);
    for (const kept of [this.wallets, this.ownedSkins, this.wantedSkins]) { kept.delete(client.sessionId); }
    const [rest] = this.state.players.values();
    // If both lost their connection, the network is to blame and nobody gains points.
    if (rest?.connected && !this.closing && isContested(this.match)) { this.settle(rest.team as Team, true); }
    this.ranked.leave(client.sessionId);
    if (rest && this.match.phase !== "waiting") {
      this.setMatch(forfeitTo(this.match, rest.team as Team));
    }
  }

  disconnect(closeCode?: number) {
    this.closing = true;
    return super.disconnect(closeCode);
  }

  /** Asks who owns what. Without an answer everyone keeps the skins they had, because a fault elsewhere is not a sale. */
  private async checkSkins(id: string, wallet: string): Promise<void> {
    try {
      const owned = await walletSkins.of(wallet);
      // The player may have left in the meantime.
      if (this.wallets.get(id) !== wallet) { return; }
      this.ownedSkins.set(id, owned);
      this.dress(id);
    } catch (error) {
      console.error("[skins] not read:", error instanceof Error ? error.message : error);
    }
  }

  /** Puts the right skins on the weapons a player carries. */
  private dress(id: string): void {
    const player = this.state.players.get(id);
    if (!player) { return; }
    const code = (arm: number) => skinCode(skinFor(arm, this.ownedSkins.get(id) ?? {}, this.wantedSkins.get(id)));
    player.assign({ primarySkin: code(player.primary), secondarySkin: code(player.secondary), meleeSkin: code(player.melee) });
  }

  private step(ctx: StepContext) {
    for (const [id, player] of this.state.players) { this.stepInputs(id, player, ctx.dt); }
    if (this.paused) { this.pendingHits = []; return; }
    this.stepBot(ctx.dt);
    this.stepGrenades(ctx.dt);
    this.stepSmokes();
    this.applyHits();
    this.setMatch(advanceMatch(this.match, this.seats()));
  }

  private stepInputs(id: string, player: Player, dt: number) {
    const budget = this.budgets.get(id);
    const channel = this.inputs.get(id);
    if (!budget || !channel) { return; }
    budget.refill();
    while (channel.size > 0 && budget.trySpend()) {
      const cmd = channel.next();
      if (!cmd) { return; }
      this.act(id, player, cmd, dt);
    }
  }

  private stepBot(dt: number) {
    const bot = this.state.players.get(BOT_ID);
    if (!this.brain || !bot) { return; }
    const [, foe] = this.opponentOf(BOT_ID);
    // It fights only during a round. In between it just stands there.
    const idle: Command = { buttons: 0, yaw: bot.yaw, pitch: 0, slot: bot.slot };
    this.act(BOT_ID, bot, this.match.phase === "live" ? this.brain.think(bot, foe && poseOf(foe), [...this.state.smokes.values()], bot.hp) : idle, dt);
  }

  private act(id: string, player: Player, cmd: Command, dt: number) {
    player.yaw = cmd.yaw;
    player.pitch = cmd.pitch;
    const action = stepPlayer(player, cmd, dt, ARENA);
    if (action) { this.attack(id, player, action); }
  }

  private attack(id: string, player: Player, action: Action) {
    if (id !== BOT_ID && (action.kind === "gun" || action.kind === "rocket")) { this.brain?.hear(player); }
    if (action.kind === "heal") {
      player.hp = Math.min(MAX_HP, player.hp + HEAL_AMOUNT);
      player.hurt = player.hp < MAX_HP;
      return;
    }
    if (action.kind === "grenade" || action.kind === "rocket") { this.launch(id, player, action); return; }
    const [victimId, victim] = this.opponentOf(id);
    const pose = victim?.alive ? this.poseSeenBy(id, victim) : null;
    const shots = resolveShots(player, player.yaw, player.pitch, action, pose, ARENA);
    this.announce(id, action.arm, shots[0]!.from, shots.map((s) => s.to));
    const hits = shots.filter((s) => s.hit);
    if (hits.length > 0 && victimId) { this.pendingHits.push({ attackerId: id, victimId, ...combined(hits) }); }
  }

  private announce(by: string, arm: number, from: Vec3, to: Vec3[]) {
    this.broadcast("shot", { by, arm, from, to } satisfies ServerMessages["shot"], { except: this.clients.get(by) });
  }

  private launch(ownerId: string, player: Player, { arm, fuse }: Action) {
    const { yaw, pitch } = player;
    const body = arm === Arm.LAUNCHER ? launchRocket(player, yaw, pitch) : throwGrenade(player, yaw, pitch, arm, fuse);
    this.release(ownerId, player, arm, body);
    if (arm === Arm.LAUNCHER) { this.announce(ownerId, arm, { x: body.x, y: body.y, z: body.z }, []); }
  }

  private release(ownerId: string, { yaw, pitch }: Player, arm: number, body: GrenadeBody) {
    const key = String(this.nextGrenadeId++);
    this.flying.set(key, { ownerId, arm, body });
    this.state.grenades.set(key, new Grenade().assign({ x: body.x, y: body.y, z: body.z, arm, yaw, pitch }));
  }

  /** The target as the shooter saw it on screen, which makes up for network delay. */
  private poseSeenBy(shooterId: string, target: Player): TargetPose {
    if (shooterId === BOT_ID) { return poseOf(target); }
    const seen = this.rewind.lastSeenBy(shooterId);
    return {
      x: seen.value(target, "x"), y: seen.value(target, "y"), z: seen.value(target, "z"),
      height: seen.value(target, "height"), yaw: seen.value(target, "yaw"), shielded: isShieldUp(target),
    };
  }

  private stepGrenades(dt: number) {
    for (const [key, live] of this.flying) {
      const [, foe] = this.opponentOf(live.ownerId);
      const body = live.arm === Arm.LAUNCHER
        ? stepRocket(live.body, dt, foe?.alive ? foe : null, ARENA) : stepGrenade(live.body, dt, ARENA);
      if (body.fuse > 0) {
        this.flying.set(key, { ...live, body });
        this.state.grenades.get(key)?.assign({ x: body.x, y: body.y, z: body.z });
        continue;
      }
      this.flying.delete(key);
      this.state.grenades.delete(key);
      if (live.arm === Arm.SMOKE) {
        this.smokeTicks.set(key, SMOKE_TICKS);
        this.state.smokes.set(key, new Smoke().assign({ x: body.x, y: body.y, z: body.z }));
        continue;
      }
      this.explode(live.ownerId, live.arm, { x: body.x, y: body.y + 0.1, z: body.z }, body.direct === true);
    }
  }

  private stepSmokes() {
    for (const [key, left] of this.smokeTicks) {
      if (left > 1) { this.smokeTicks.set(key, left - 1); continue; }
      this.smokeTicks.delete(key);
      this.state.smokes.delete(key);
    }
  }

  private explode(ownerId: string, arm: number, at: Vec3, direct: boolean) {
    const radius = arm === Arm.LAUNCHER ? ROCKET_BLAST_RADIUS : BLAST_RADIUS;
    this.broadcast("explosion", { at, radius } satisfies ServerMessages["explosion"]);
    const weapon = WEAPONS[arm]!;
    for (const [id, player] of this.state.players) {
      if (!player.alive) { continue; }
      const scale = id === ownerId ? SELF_DAMAGE_SCALE : 1;
      const full = arm === Arm.LAUNCHER
        ? rocketDamage(at, player, direct && id !== ownerId, weapon, radius, ARENA) : blastDamage(at, player, radius, weapon.damage, ARENA);
      const damage = Math.round(full * scale);
      if (damage > 0) {
        const chest = { x: player.x, y: player.y + player.height * 0.6, z: player.z };
        this.pendingHits.push({ attackerId: ownerId, victimId: id, damage, head: false, at: chest, from: at, cover: blastCover(poseOf(player), at) });
      }
    }
  }

  /** Applied after everyone has acted, so two players can trade kills within one tick. */
  private applyHits() {
    const hits = this.pendingHits;
    this.pendingHits = [];
    if (this.match.phase !== "live") { return; }
    for (const hit of hits) {
      const victim = this.state.players.get(hit.victimId);
      if (!victim?.alive) { continue; }
      const { blocked, through } = hit.cover > 0 ? splitHit(hit.damage, hit.cover, victim.secondaryAmmo) : { blocked: 0, through: hit.damage };
      if (blocked > 0) { victim.secondaryAmmo -= blocked; }
      const broke = blocked > 0 && victim.secondaryAmmo === 0;
      const lost = Math.min(victim.hp, absorbed(through, victim.armor));
      if (lost > 0) {
        victim.hp -= lost;
        victim.hurt = true;
        victim.healing = 0;
      }
      victim.alive = victim.hp > 0;
      if (!victim.alive && victim.cookTicks > 0) {
        this.release(hit.victimId, victim, Arm.GRENADE, dropGrenade(victim));
        victim.cookTicks = 0;
      }
      if (hit.attackerId !== hit.victimId) {
        this.clients.get(hit.attackerId)?.send("hit", {
          damage: lost, blocked, broke, head: hit.head, killed: !victim.alive, at: hit.at,
        } satisfies ServerMessages["hit"]);
      }
      this.clients.get(hit.victimId)?.send("hurt", {
        damage: lost, blocked, broke, from: hit.from,
      } satisfies ServerMessages["hurt"]);
    }
  }

  private setMatch(next: Match) {
    const previous = this.match;
    if (next === previous) { return; }
    this.match = next;
    if (next.phase !== previous.phase) {
      this.enterPhase(next);
      const winner = next.phase === "roundEnd" ? matchWinner(next) : null;
      if (winner !== null) { this.settle(winner, false); }
    }
    this.state.secondsLeft = Math.ceil(next.ticksLeft / TICK_RATE);
  }

  private settle(winner: Team, forfeit: boolean) {
    for (const [id, message] of this.ranked.settle({ winner, scores: this.match.scores, forfeit })) {
      this.clients.get(id)?.send("rating", message satisfies ServerMessages["rating"]);
    }
  }

  private enterPhase(next: Match) {
    if (next.phase === "countdown" || next.phase === "waiting") {
      this.flying.clear();
      this.state.grenades.clear();
      this.smokeTicks.clear();
      this.state.smokes.clear();
      // The computer brings something different every round.
      if (this.brain) { this.loadouts.set(BOT_ID, randomLoadout()); }
      for (const [id, player] of this.state.players) { this.respawn(id, player); }
      // An NFT may have been sold since the last match.
      if (next.phase === "countdown" && next.round === 1) { for (const [id, wallet] of this.wallets) { void this.checkSkins(id, wallet); } }
    }
    for (const player of this.state.players.values()) {
      player.frozen = next.phase === "countdown";
      player.rematch = false;
    }
    const bot = this.state.players.get(BOT_ID);
    if (bot) {
      bot.rematch = next.phase === "matchEnd";
      if (next.phase === "countdown") { this.brain?.startRound(bot.yaw, SPAWNS[this.sideOf(bot) === 0 ? 1 : 0]); }
    }
    this.state.assign({
      phase: next.phase, round: next.round, score0: next.scores[0], score1: next.scores[1],
      winner: next.winner, forfeit: next.forfeit,
    });
  }

  /** Takes effect at once while nobody is fighting, otherwise when the next round starts. */
  private chooseLoadout(id: string, loadout: Loadout) {
    this.loadouts.set(id, loadout);
    if (this.match.phase === "waiting" || this.match.phase === "countdown") {
      this.state.players.get(id)?.assign(armedWith(loadout));
      this.dress(id);
    }
  }

  private respawn(id: string, player: Player) {
    const { x, y, z, yaw } = SPAWNS[this.sideOf(player)];
    player.assign({ ...freshLoadout(this.loadouts.get(id)), x, y, z, yaw, pitch: 0, hp: MAX_HP });
    this.dress(id);
  }

  /** Sides swap every round, in case one of them turns out to be better. */
  private sideOf(player: Player): Team { return ((player.team + this.match.round) % 2) as Team; }

  private voteRematch(id: string) {
    const player = this.state.players.get(id);
    if (!player || this.match.phase !== "matchEnd" || this.match.forfeit) { return; }
    player.rematch = true;
    const players = [...this.state.players.values()];
    if (players.length === 2 && players.every((p) => p.rematch)) { this.setMatch(startMatch()); }
  }

  private seats(): Seats {
    const hpOf = (team: Team): number | null =>
      [...this.state.players.values()].find((p) => p.team === team)?.hp ?? null;
    return [hpOf(0), hpOf(1)];
  }

  private opponentOf(id: string): [string, Player] | [null, null] {
    for (const [otherId, player] of this.state.players) {
      if (otherId !== id) { return [otherId, player]; }
    }
    return [null, null];
  }
}
