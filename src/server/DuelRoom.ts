import { Room, type Client, type StepContext } from "colyseus";
import { ARENA, ARENA_HALF_X, ARENA_HALF_Z, SPAWNS } from "../shared/arena.ts";
import { BOT_LABELS, isBotLevel, type BotLevel } from "../shared/bots.ts";
import { ALL_BUTTONS } from "../shared/buttons.ts";
import { blastDamage, resolveShot, type TargetPose } from "../shared/combat.ts";
import { MAX_HP, MAX_REWIND_MS, PATCH_MS, RECONNECT_SECONDS, TICK_RATE } from "../shared/constants.ts";
import { BLAST_RADIUS, SELF_DAMAGE_SCALE, stepGrenade, throwGrenade, type GrenadeBody } from "../shared/grenade.ts";
import {
  advanceMatch, forfeitTo, isContested, matchWinner, newMatch, startMatch, type Match, type Seats, type Team,
} from "../shared/match.ts";
import type { ServerMessages } from "../shared/messages.ts";
import { freshLoadout, stepPlayer, type Action, type Command } from "../shared/player.ts";
import { DuelState, Grenade, Player, PlayerInput } from "../shared/schema.ts";
import type { Vec3 } from "../shared/vec.ts";
import { Slot, WEAPONS } from "../shared/weapons.ts";
import { RankedSeats } from "./accounts/RankedSeats.ts";
import { accounts } from "./accounts/store.ts";
import { BotBrain } from "./bot/BotBrain.ts";
import { NavGrid } from "./bot/NavGrid.ts";
import { SKILLS } from "./bot/skills.ts";
import { InputBudget } from "./InputBudget.ts";
import { cleanName } from "./names.ts";

const MAX_PITCH = Math.PI / 2 - 0.01;
/** Seat id of the computer opponent. Real session ids are random and longer. */
const BOT_ID = "bot";
const TAU = Math.PI * 2;
/** Input runs at 60 messages a second. The rest is headroom for bursts after a stall. */
const MAX_MESSAGES_PER_SECOND = 200;

interface PendingHit { attackerId: string; victimId: string; damage: number; head: boolean; at: Vec3; from: Vec3; }
interface LiveGrenade { ownerId: string; body: GrenadeBody; }

/** Built once, because the map never changes. */
const NAV = new NavGrid(ARENA, ARENA_HALF_X, ARENA_HALF_Z);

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
      f.slot = Math.min(f.slot, WEAPONS.length - 1);
      f.yaw = finite(f.yaw) % TAU;
      f.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, finite(f.pitch)));
    },
  });
  rewind = this.allowRewindState({ maxRewindMs: MAX_REWIND_MS });

  private match: Match = newMatch();
  private readonly budgets = new Map<string, InputBudget>();
  private readonly flying = new Map<string, LiveGrenade>();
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
    pause: (_client: Client, on: unknown) => { this.paused = this.brain !== null && on === true; },
  };

  async onCreate(options?: { bot?: unknown }) {
    this.rewind.attachAll(this.state.players, { fields: ["x", "y", "z", "height"] });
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
  }

  private addBot(level: BotLevel) {
    this.maxClients = 1;
    this.paused = true;
    this.brain = new BotBrain(SKILLS[level], NAV, ARENA);
    this.seat(BOT_ID, `AI ${BOT_LABELS[level]}`);
  }

  private seat(id: string, name: string): Player {
    const taken = [...this.state.players.values()].map((p) => p.team);
    const player = new Player();
    player.name = name;
    player.team = taken.includes(0) ? 1 : 0;
    this.state.players.set(id, player);
    this.respawn(player);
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

  private step(ctx: StepContext) {
    for (const [id, player] of this.state.players) { this.stepInputs(id, player, ctx.dt); }
    if (this.paused) { this.pendingHits = []; return; }
    this.stepBot(ctx.dt);
    this.stepGrenades(ctx.dt);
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
    this.act(BOT_ID, bot, this.match.phase === "live" ? this.brain.think(bot, foe) : idle, dt);
  }

  private act(id: string, player: Player, cmd: Command, dt: number) {
    player.yaw = cmd.yaw;
    player.pitch = cmd.pitch;
    const action = stepPlayer(player, cmd, dt, ARENA);
    if (action) { this.attack(id, player, action); }
  }

  private attack(id: string, player: Player, action: Action) {
    if (id !== BOT_ID && action.kind === "gun") { this.brain?.hear(player); }
    if (action.kind === "grenade") {
      const key = String(this.nextGrenadeId++);
      const body = throwGrenade(player, player.yaw, player.pitch);
      this.flying.set(key, { ownerId: id, body });
      this.state.grenades.set(key, new Grenade().assign({ x: body.x, y: body.y, z: body.z }));
      return;
    }
    const [victimId, victim] = this.opponentOf(id);
    const pose = victim?.alive ? this.poseSeenBy(id, victim) : null;
    const shot = resolveShot(player, player.yaw, player.pitch, action, pose, ARENA);
    this.broadcast("shot", { by: id, slot: action.slot, from: shot.from, to: shot.to } satisfies ServerMessages["shot"], {
      except: this.clients.get(id),
    });
    if (shot.hit && victimId) {
      this.pendingHits.push({
        attackerId: id, victimId, damage: shot.damage, head: shot.head, at: shot.to, from: shot.from,
      });
    }
  }

  /** The target as the shooter saw it on screen, which makes up for network delay. */
  private poseSeenBy(shooterId: string, target: Player): TargetPose {
    if (shooterId === BOT_ID) { return target; }
    const seen = this.rewind.lastSeenBy(shooterId);
    return {
      x: seen.value(target, "x"), y: seen.value(target, "y"), z: seen.value(target, "z"),
      height: seen.value(target, "height"),
    };
  }

  private stepGrenades(dt: number) {
    for (const [key, live] of this.flying) {
      const body = stepGrenade(live.body, dt, ARENA);
      if (body.fuse > 0) {
        this.flying.set(key, { ...live, body });
        this.state.grenades.get(key)?.assign({ x: body.x, y: body.y, z: body.z });
        continue;
      }
      this.flying.delete(key);
      this.state.grenades.delete(key);
      this.explode(live.ownerId, { x: body.x, y: body.y + 0.1, z: body.z });
    }
  }

  private explode(ownerId: string, at: Vec3) {
    this.broadcast("explosion", { at } satisfies ServerMessages["explosion"]);
    const max = WEAPONS[Slot.GRENADE]!.damage;
    for (const [id, player] of this.state.players) {
      if (!player.alive) { continue; }
      const scale = id === ownerId ? SELF_DAMAGE_SCALE : 1;
      const damage = Math.round(blastDamage(at, player, BLAST_RADIUS, max, ARENA) * scale);
      if (damage > 0) {
        const chest = { x: player.x, y: player.y + player.height * 0.6, z: player.z };
        this.pendingHits.push({ attackerId: ownerId, victimId: id, damage, head: false, at: chest, from: at });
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
      victim.hp = Math.max(0, victim.hp - hit.damage);
      victim.alive = victim.hp > 0;
      if (hit.attackerId !== hit.victimId) {
        this.clients.get(hit.attackerId)?.send("hit", {
          damage: hit.damage, head: hit.head, killed: !victim.alive, at: hit.at,
        } satisfies ServerMessages["hit"]);
      }
      this.clients.get(hit.victimId)?.send("hurt", {
        damage: hit.damage, from: hit.from,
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
      for (const player of this.state.players.values()) { this.respawn(player); }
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

  private respawn(player: Player) {
    const { x, y, z, yaw } = SPAWNS[this.sideOf(player)];
    player.assign({ ...freshLoadout(), x, y, z, yaw, pitch: 0, hp: MAX_HP });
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
