import type { Box } from "../../shared/arena.ts";
import { Button } from "../../shared/buttons.ts";
import { rayWorld } from "../../shared/collision.ts";
import { isBehind, type TargetPose } from "../../shared/combat.ts";
import { GRAVITY, MAX_HP, TICK_RATE } from "../../shared/constants.ts";
import { ROCKET_SPEED, smokeBetween, THROW_LIFT, THROW_SPEED } from "../../shared/grenade.ts";
import { ammoOf, eyeOf, isScoped, loadoutOf, type Command, type SimState } from "../../shared/player.ts";
import { isCovered } from "../../shared/shield.ts";
import { directionFrom, type Vec3 } from "../../shared/vec.ts";
import { Arm, GRENADE_FUSE_TICKS, HEAL_AMOUNT, Slot, WEAPONS } from "../../shared/weapons.ts";
import type { NavGrid } from "./NavGrid.ts";
import type { Skill } from "./skills.ts";

/** Places worth checking when the opponent is out of sight. */
export const PATROL: readonly Vec3[] = [
  { x: -17, y: 0, z: 5 }, { x: 17, y: 0, z: -5 }, { x: -17, y: 0, z: -6 }, { x: 17, y: 0, z: 6 },
  { x: 0, y: 0, z: 0 }, { x: -2.5, y: 3, z: 1 }, { x: 2.5, y: 3, z: -1 }, { x: 0, y: 3, z: 13 }, { x: 0, y: 3, z: -13 },
  { x: -7, y: 0, z: -2 }, { x: 7, y: 0, z: 2 }, { x: -3, y: 0, z: 9.8 }, { x: 3, y: 0, z: -9.8 },
  { x: -19.5, y: 1.5, z: -13 }, { x: 19.5, y: 1.5, z: 13 }, { x: -5, y: 0, z: -9.5 }, { x: 5, y: 0, z: 9.5 },
];

export interface Foe extends TargetPose { vx: number; vz: number; alive: boolean; }

const FIELD_OF_VIEW = Math.PI * 0.6;
/** Closer than this, the bot notices the opponent in any direction. */
const AWARE_DISTANCE = 3;
/** Closer than this, it sees someone even through smoke. */
const TOUCHING_DISTANCE = 1.5;
/** Share of a melee weapon's reach at which the bot starts to swing. */
const MELEE_SHARE = 0.85;

/** How a primary weapon is used: the distance to keep in a fight, and the distances at which it is worth firing. */
interface Habit { near: number; far: number; min: number; max: number; }
const DEFAULT_HABIT: Habit = { near: 5, far: 15, min: 0, max: Infinity };
const HABITS: Partial<Record<number, Habit>> = {
  [Arm.SHOTGUN]: { near: 0, far: 4, min: 0, max: 13 },
  [Arm.SNIPER]: { near: 10, far: 28, min: 5, max: Infinity },
  [Arm.LAUNCHER]: { near: 9, far: 18, min: 6.5, max: Infinity },
};
/** Keeps the bot from swapping weapons back and forth at the edge of a distance. */
const SWAP_MARGIN = 1.5;
/** Distances from which a dash ends within reach of the blade. */
const DASH_MIN = 3.2;
const DASH_MAX = 6.5;
/** Time the bot gives a dash attack before it goes back to its guns. */
const CHARGE_TICKS = Math.round(0.9 * TICK_RATE);
/** Time without seeing the opponent before the bot dares to use a first-aid kit. */
const SAFE_TICKS = Math.round(0.6 * TICK_RATE);
/** Closer than this, a bot with an empty gun rushes in behind its shield instead of reloading in the open. */
const RUSH_DISTANCE = 7;
/** Distance at which the bot circles someone behind a shield: close enough to get around it, out of reach of most blades. */
const CIRCLE_DISTANCE = 3.6;
const SMOKE_MIN = 6;
const SMOKE_MAX = 22;
const MEMORY_TICKS = 5 * TICK_RATE;
const REPATH_TICKS = 12;
const STUCK_TICKS = 30;
const SLIDE_HOLD_TICKS = 35;
const GRENADE_MIN = 7;
const GRENADE_MAX = 16;
/** Time left on a grenade after it lands. Short enough to leave no time to run. */
const GRENADE_REST_TICKS = 12;
/** Never holds a grenade longer than this, whatever the aim looks like. */
const COOK_LIMIT = GRENADE_FUSE_TICKS - 40;

const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (from: Vec3, to: Vec3): number => Math.atan2(-(to.x - from.x), -(to.z - from.z));
const pitchTo = (from: Vec3, to: Vec3): number => Math.atan2(to.y - from.y, flat(from, to));

/** The second slot may hold a shield, which can neither shoot nor reload. */
const hasSecondGun = (self: SimState): boolean => WEAPONS[self.secondary]!.kind === "gun";

const chestOf = (foe: Foe): Vec3 => ({ x: foe.x, y: foe.y + foe.height * 0.62, z: foe.z });

/** Movement keys that carry a player facing `yaw` in a world direction. */
function keysToward(dx: number, dz: number, yaw: number): number {
  const length = Math.hypot(dx, dz);
  if (length < 0.01) { return 0; }
  const forward = (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / length;
  const right = (Math.cos(yaw) * dx - Math.sin(yaw) * dz) / length;
  const threshold = 0.38;
  return (forward > threshold ? Button.FORWARD : forward < -threshold ? Button.BACK : 0)
    | (right > threshold ? Button.RIGHT : right < -threshold ? Button.LEFT : 0);
}

const airTimeOf = (pitch: number): number => {
  const vy = Math.sin(pitch) * THROW_SPEED + THROW_LIFT;
  return (vy + Math.sqrt(vy * vy + 2 * GRAVITY * 1.6)) / GRAVITY;
};

/** Pitch that lands a grenade closest to `distance`, ignoring bounces. */
function lobPitch(distance: number): number {
  let best = 0;
  let bestMiss = Infinity;
  for (let pitch = -0.4; pitch <= 0.7; pitch += 0.05) {
    const miss = Math.abs(Math.cos(pitch) * THROW_SPEED * airTimeOf(pitch) - distance);
    if (miss < bestMiss) { best = pitch; bestMiss = miss; }
  }
  return best;
}

/**
 * Plays like a person at a keyboard: it only produces input commands, so it obeys
 * the same movement, ammo, and cooldown rules. It acts on what it sees and hears.
 */
export class BotBrain {
  private yaw = 0;
  private pitch = 0;
  private seenTicks = 0;
  private lostTicks = MEMORY_TICKS;
  private lastKnown: Vec3 | null = null;
  private goal: Vec3 | null = null;
  private waypoint: Vec3 | null = null;
  private repathIn = 0;
  private stuckTicks = 0;
  private lastPosition: Vec3 = { x: 0, y: 0, z: 0 };
  private error = { yaw: 0, pitch: 0 };
  private errorTicks = 0;
  private burstTicks = 0;
  private pauseTicks = 0;
  private strafe = 1;
  private strafeTicks = 0;
  private slideTicks = 0;
  private chargeTicks = 0;
  private smokes: readonly Vec3[] = [];

  constructor(
    private readonly skill: Skill,
    private readonly nav: NavGrid,
    private readonly boxes: readonly Box[],
    private readonly random: () => number = Math.random,
  ) {}

  /** Forgets the last round and heads for where the opponent starts. */
  startRound(yaw: number, foeSpawn: Vec3): void {
    Object.assign(this, {
      yaw, pitch: 0, seenTicks: 0, lostTicks: MEMORY_TICKS, lastKnown: null, goal: { x: foeSpawn.x, y: foeSpawn.y, z: foeSpawn.z },
      waypoint: null, repathIn: 0, stuckTicks: 0, burstTicks: 0, pauseTicks: 0, slideTicks: 0, chargeTicks: 0,
    });
  }

  /** A gunshot or a hit gives away where it came from. */
  hear(at: Vec3): void {
    if (this.seenTicks > 0) { return; }
    // Named fields, because spreading a synchronised player copies nothing.
    this.lastKnown = { x: at.x, y: at.y, z: at.z };
    this.lostTicks = 0;
    this.goal = { x: at.x, y: at.y, z: at.z };
    this.repathIn = 0;
  }

  think(self: SimState, foe: Foe | null, smokes: readonly Vec3[] = [], hp = MAX_HP): Command {
    this.smokes = smokes;
    const visible = foe !== null && foe.alive && this.canSee(self, foe);
    if (visible) {
      this.seenTicks++;
      this.lostTicks = 0;
      this.lastKnown = { x: foe.x, y: foe.y, z: foe.z };
      if (self.cookTicks > 0) { return this.finishThrow(self, true); }
      return this.shouldHide(self, foe) ? this.throwSmoke(self, foe) : this.fight(self, foe);
    }
    this.seenTicks = 0;
    this.lostTicks++;
    if (self.cookTicks > 0) { return this.finishThrow(self, false); }
    if (this.shouldHeal(self, hp)) { return this.heal(self); }
    return this.shouldThrow(self) ? this.throwGrenade(self) : this.search(self);
  }

  private canSee(self: SimState, foe: Foe): boolean {
    const eye = eyeOf(self);
    const distance = flat(self, foe);
    if (distance > AWARE_DISTANCE && Math.abs(wrap(yawTo(self, foe) - this.yaw)) > FIELD_OF_VIEW) { return false; }
    return [0.5, 0.9].some((part) => {
      const point = { x: foe.x, y: foe.y + foe.height * part, z: foe.z };
      const d = Math.hypot(point.x - eye.x, point.y - eye.y, point.z - eye.z);
      const dir = { x: (point.x - eye.x) / d, y: (point.y - eye.y) / d, z: (point.z - eye.z) / d };
      return rayWorld(eye, dir, d, this.boxes) >= d && (distance < TOUCHING_DISTANCE || !smokeBetween(eye, point, this.smokes));
    });
  }

  private fight(self: SimState, foe: Foe): Command {
    const distance = flat(self, foe);
    const slot = this.charges(self, foe, distance) ? Slot.MELEE : this.chooseWeapon(self, distance);
    const arm = loadoutOf(self)[slot]!;
    const eye = eyeOf(self);
    const target = arm === Arm.LAUNCHER ? this.rocketTarget(eye, foe, distance) : chestOf(foe);
    this.wander(foe);
    const offBy = this.turnTo(yawTo(eye, target) + this.error.yaw, pitchTo(eye, target) + this.error.pitch);

    let buttons = this.chargeTicks > 0 ? Button.FORWARD : this.dance(self, foe, distance, slot);
    if (this.chargeTicks > 0 && self.slot === Slot.MELEE && self.dashCooldown === 0 && offBy < 0.15) { buttons |= Button.AIM; }
    if (WEAPONS[arm]!.scoped) { buttons |= Button.AIM; }
    const ready = this.seenTicks >= this.skill.reactionTicks && offBy < 0.03 + 0.3 / Math.max(distance, 1) && WEAPONS[arm]!.kind !== "shield";
    if (ready && (!WEAPONS[arm]!.scoped || isScoped(self)) && this.holdTrigger(self, slot)) {
      buttons |= WEAPONS[arm]!.backstab && isBehind(self, foe) ? Button.AIM : Button.FIRE;
    }
    return this.command(buttons, slot);
  }

  /** With the katana in the kit, the bot now and then dashes in, on level ground only. */
  private charges(self: SimState, foe: Foe, distance: number): boolean {
    if (this.chargeTicks > 0) { this.chargeTicks--; return true; }
    const possible = self.melee === Arm.KATANA && self.dashCooldown === 0 && distance > DASH_MIN && distance < DASH_MAX
      && Math.abs(foe.y - self.y) < 0.6 && this.seenTicks >= this.skill.reactionTicks;
    if (possible && this.chance(this.skill.slideChance * 2)) { this.chargeTicks = CHARGE_TICKS; }
    return this.chargeTicks > 0;
  }

  private chooseWeapon(self: SimState, distance: number): number {
    const pointBlank = self.primary === Arm.SHOTGUN && self.primaryAmmo > 0;
    if (distance < WEAPONS[self.melee]!.range * MELEE_SHARE && !pointBlank) { return Slot.MELEE; }
    const { min, max } = HABITS[self.primary] ?? DEFAULT_HABIT;
    const margin = self.slot === Slot.PRIMARY ? SWAP_MARGIN : 0;
    if (self.primaryAmmo > 0 && distance >= min - margin && distance <= max + margin) { return Slot.PRIMARY; }
    if (!hasSecondGun(self)) {
      const behindShield = self.slot === Slot.SECONDARY ? SWAP_MARGIN : 0;
      const rushes = self.primaryAmmo > 0 ? distance > max : distance < RUSH_DISTANCE + behindShield;
      return self.secondaryAmmo > 0 && rushes ? Slot.SECONDARY : Slot.PRIMARY;
    }
    // A reload takes longer than drawing the secondary weapon.
    return self.secondaryAmmo > 0 ? Slot.SECONDARY : Slot.PRIMARY;
  }

  /** Where the opponent will be when the rocket arrives. Aims at the floor, so that a near miss still hurts. */
  private rocketTarget(eye: Vec3, foe: Foe, distance: number): Vec3 {
    const time = distance / ROCKET_SPEED;
    const ahead = { x: foe.x + foe.vx * time, y: foe.y + 0.2, z: foe.z + foe.vz * time };
    const d = Math.hypot(ahead.x - eye.x, ahead.y - eye.y, ahead.z - eye.z);
    const dir = { x: (ahead.x - eye.x) / d, y: (ahead.y - eye.y) / d, z: (ahead.z - eye.z) / d };
    return rayWorld(eye, dir, d, this.boxes) >= d ? ahead : chestOf(foe);
  }

  /** Aim drifts to a new random offset a few times a second, like an unsteady hand. */
  private wander(foe: Foe): void {
    if (this.errorTicks-- > 0) { return; }
    this.errorTicks = 10 + Math.floor(this.random() * 14);
    const side = Math.abs(foe.vx * Math.cos(this.yaw) - foe.vz * Math.sin(this.yaw));
    const size = (this.skill.aimError + this.skill.trackingError * side) * Math.sqrt(this.random());
    const angle = this.random() * Math.PI * 2;
    this.error = { yaw: Math.cos(angle) * size, pitch: Math.sin(angle) * size * 0.6 };
  }

  /** Turns at a limited speed and returns how far off the view still is. */
  private turnTo(yaw: number, pitch: number): number {
    const limit = this.skill.turnRate / TICK_RATE;
    const dyaw = wrap(yaw - this.yaw);
    const dpitch = pitch - this.pitch;
    this.yaw = wrap(this.yaw + Math.max(-limit, Math.min(limit, dyaw)));
    this.pitch += Math.max(-limit, Math.min(limit, dpitch));
    return Math.hypot(wrap(yaw - this.yaw), pitch - this.pitch);
  }

  private holdTrigger(self: SimState, slot: number): boolean {
    if (slot === Slot.MELEE) { return true; }
    if (this.pauseTicks > 0) { this.pauseTicks--; return false; }
    if (this.burstTicks <= 0) {
      const [min, max] = this.skill.burst;
      this.burstTicks = min + Math.floor(this.random() * (max - min));
    }
    this.burstTicks--;
    if (this.burstTicks <= 0) { this.pauseTicks = this.skill.pauseTicks; }
    // Other weapons need the trigger released between shots.
    return WEAPONS[loadoutOf(self)[slot]!]!.automatic || (self.cooldown === 0 && !self.triggerLatch);
  }

  /** Strafes around the opponent while keeping a comfortable distance. */
  private dance(self: SimState, foe: Foe, distance: number, slot: number): number {
    if (this.strafeTicks-- <= 0) {
      this.strafe = this.random() < 0.5 ? -1 : 1;
      this.strafeTicks = 20 + Math.floor(this.random() * 45);
    }
    const dx = (foe.x - self.x) / Math.max(distance, 0.01);
    const dz = (foe.z - self.z) / Math.max(distance, 0.01);
    const guarded = isCovered(foe, self);
    if (guarded) { this.strafe = this.wayAround(foe, dx, dz); }
    const advancing = WEAPONS[loadoutOf(self)[slot]!]!.kind === "shield";
    const { near, far } = advancing ? { near: 0, far: 0 }
      : guarded ? { near: CIRCLE_DISTANCE - 0.6, far: CIRCLE_DISTANCE } : HABITS[self.primary] ?? DEFAULT_HABIT;
    const closing = distance > far ? 1 : distance < near && distance > WEAPONS[self.melee]!.range * MELEE_SHARE ? -0.8 : 0;
    const keys = keysToward(-dz * this.strafe + dx * closing, dx * this.strafe + dz * closing, this.yaw);
    return keys | (this.chance(this.skill.jumpChance) ? Button.JUMP : 0);
  }

  /** The side on which the back of someone behind a shield is nearer. Keeps going the same way when both are equally far. */
  private wayAround(foe: Foe, dx: number, dz: number): number {
    const turnedAway = dz * Math.sin(foe.yaw!) - dx * Math.cos(foe.yaw!);
    return Math.abs(turnedAway) < 0.15 ? this.strafe : -Math.sign(turnedAway);
  }

  private search(self: SimState): Command {
    const next = this.nextPoint(self);
    const eye = eyeOf(self);
    // Keep watching the last known spot for a moment, otherwise look where we are going.
    const watch = this.lastKnown && this.lostTicks < TICK_RATE ? this.lastKnown : next;
    this.turnTo(yawTo(self, watch), watch === next ? 0 : pitchTo(eye, { ...watch, y: watch.y + 1.2 }));

    let buttons = keysToward(next.x - self.x, next.z - self.z, this.yaw) | this.unstick(self);
    if (this.slideTicks > 0) { this.slideTicks--; buttons |= Button.SLIDE; }
    else if (flat(self, next) > 6 && this.chance(this.skill.slideChance)) { this.slideTicks = SLIDE_HOLD_TICKS; }

    const slot = !hasSecondGun(self) || self.primaryAmmo < WEAPONS[self.primary]!.magazine || self.secondaryAmmo > WEAPONS[self.secondary]!.magazine / 3
      ? Slot.PRIMARY : Slot.SECONDARY;
    if (this.lostTicks > TICK_RATE / 2 && ammoOf(self, slot) < WEAPONS[loadoutOf(self)[slot]!]!.magazine / 2) { buttons |= Button.RELOAD; }
    return this.command(buttons, slot);
  }

  /** Where to walk right now. Picks a new destination on arrival, and stays put if there is no route. */
  private nextPoint(self: SimState): Vec3 {
    if (!this.goal || flat(self, this.goal) < 1.5) {
      this.goal = PATROL[Math.floor(this.random() * PATROL.length)]!;
      this.repathIn = 0;
    }
    if (this.repathIn-- <= 0) {
      this.repathIn = REPATH_TICKS;
      const path = this.nav.findPath(self, this.goal);
      // The path may stop short of a spot that cannot be reached, so aim for where it really ends.
      this.goal = path?.at(-1) ?? null;
      this.waypoint = path && this.nav.shortcut(self, path);
    }
    return this.waypoint ?? { x: self.x, y: self.y, z: self.z };
  }

  /** Jumps and picks another destination after running against something for a while. */
  private unstick(self: SimState): number {
    const moved = flat(self, this.lastPosition);
    this.lastPosition = { x: self.x, y: self.y, z: self.z };
    this.stuckTicks = moved < 0.02 ? this.stuckTicks + 1 : 0;
    if (self.frozen || this.stuckTicks < STUCK_TICKS) { return 0; }
    this.stuckTicks = 0;
    this.goal = null;
    return Button.JUMP;
  }

  private shouldThrow(self: SimState): boolean {
    if (!this.skill.usesGrenade || self.utility !== Arm.GRENADE || self.frozen || self.utilities === 0 || !this.lastKnown) { return false; }
    const distance = flat(self, this.lastKnown);
    if (this.lostTicks < 15 || this.lostTicks > 2 * TICK_RATE || distance < GRENADE_MIN || distance > GRENADE_MAX) { return false; }
    // Throwing into a wall right in front would only hurt the bot itself.
    const dir = directionFrom(yawTo(self, this.lastKnown), lobPitch(distance) + 0.15);
    return rayWorld(eyeOf(self), dir, GRENADE_MIN, this.boxes) >= GRENADE_MIN;
  }

  private throwGrenade(self: SimState): Command {
    return this.lob(self, this.lastKnown!, flat(self, this.lastKnown!));
  }

  /** Keeps the live grenade in hand so that it goes off soon after landing, or throws at once when seen. */
  private finishThrow(self: SimState, seen: boolean): Command {
    const target = this.lastKnown ?? { x: self.x - Math.sin(this.yaw) * GRENADE_MAX, y: self.y, z: self.z - Math.cos(this.yaw) * GRENADE_MAX };
    const pitch = lobPitch(flat(self, target));
    const offBy = this.turnTo(yawTo(self, target), pitch);
    const ripe = seen || self.cookTicks >= GRENADE_FUSE_TICKS - GRENADE_REST_TICKS - airTimeOf(pitch) * TICK_RATE;
    const letGo = (ripe && offBy < 0.05) || self.cookTicks >= COOK_LIMIT;
    return this.command(letGo ? 0 : Button.FIRE, Slot.UTILITY);
  }

  /** Only when nothing of it would go to waste. Seeing the opponent ends it, because fighting needs a weapon in hand. */
  private shouldHeal(self: SimState, hp: number): boolean {
    return self.utility === Arm.MEDKIT && self.utilities > 0 && !self.frozen && hp <= MAX_HP - HEAL_AMOUNT && this.lostTicks > SAFE_TICKS;
  }

  /** Stays put and keeps an eye on where the opponent was last. */
  private heal(self: SimState): Command {
    if (this.lastKnown) { this.turnTo(yawTo(self, this.lastKnown), 0); }
    const start = self.slot === Slot.UTILITY && self.healing === 0 && !self.triggerLatch;
    return this.command(start ? Button.FIRE : 0, Slot.UTILITY);
  }

  /** Smoke covers the moment when the main weapon has run dry. The launcher is dry after every shot, so there the other gun counts too. */
  private shouldHide(self: SimState, foe: Foe): boolean {
    const distance = flat(self, foe);
    const dry = self.primaryAmmo === 0 && (self.primary !== Arm.LAUNCHER || !hasSecondGun(self) || self.secondaryAmmo === 0);
    return this.skill.usesGrenade && self.utility === Arm.SMOKE && self.utilities > 0 && dry
      && this.seenTicks >= this.skill.reactionTicks && distance > SMOKE_MIN && distance < SMOKE_MAX;
  }

  private throwSmoke(self: SimState, foe: Foe): Command {
    const command = this.lob(self, foe, flat(self, foe) * 0.45);
    return { ...command, buttons: command.buttons | this.dance(self, foe, flat(self, foe), Slot.UTILITY) };
  }

  private lob(self: SimState, toward: Vec3, distance: number): Command {
    const offBy = this.turnTo(yawTo(self, toward), lobPitch(distance));
    const ready = offBy < 0.03 && self.slot === Slot.UTILITY && self.cooldown === 0;
    return this.command(ready ? Button.FIRE : 0, Slot.UTILITY);
  }

  private chance(perSecond: number): boolean { return this.random() < perSecond / TICK_RATE; }

  private command(buttons: number, slot: number): Command {
    return { buttons, slot, yaw: this.yaw, pitch: this.pitch };
  }
}
