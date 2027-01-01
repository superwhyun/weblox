import type { Box } from "../../shared/arena.ts";
import { Button } from "../../shared/buttons.ts";
import { rayWorld } from "../../shared/collision.ts";
import type { TargetPose } from "../../shared/combat.ts";
import { GRAVITY, TICK_RATE } from "../../shared/constants.ts";
import { THROW_LIFT, THROW_SPEED } from "../../shared/grenade.ts";
import { ammoOf, eyeOf, type Command, type SimState } from "../../shared/player.ts";
import { directionFrom, type Vec3 } from "../../shared/vec.ts";
import { Slot, WEAPONS } from "../../shared/weapons.ts";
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
const MELEE_DISTANCE = 2.2;
const NEAR = 5;
const FAR = 15;
const MEMORY_TICKS = 5 * TICK_RATE;
const REPATH_TICKS = 12;
const STUCK_TICKS = 30;
const SLIDE_HOLD_TICKS = 35;
const GRENADE_MIN = 7;
const GRENADE_MAX = 16;

const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (from: Vec3, to: Vec3): number => Math.atan2(-(to.x - from.x), -(to.z - from.z));
const pitchTo = (from: Vec3, to: Vec3): number => Math.atan2(to.y - from.y, flat(from, to));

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

/** Pitch that lands a grenade closest to `distance`, ignoring bounces. */
function lobPitch(distance: number): number {
  let best = 0;
  let bestMiss = Infinity;
  for (let pitch = -0.4; pitch <= 0.7; pitch += 0.05) {
    const vy = Math.sin(pitch) * THROW_SPEED + THROW_LIFT;
    const airTime = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * 1.6)) / GRAVITY;
    const miss = Math.abs(Math.cos(pitch) * THROW_SPEED * airTime - distance);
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
      waypoint: null, repathIn: 0, stuckTicks: 0, burstTicks: 0, pauseTicks: 0, slideTicks: 0,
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

  think(self: SimState, foe: Foe | null): Command {
    const visible = foe !== null && foe.alive && this.canSee(self, foe);
    if (visible) {
      this.seenTicks++;
      this.lostTicks = 0;
      this.lastKnown = { x: foe.x, y: foe.y, z: foe.z };
      return this.fight(self, foe);
    }
    this.seenTicks = 0;
    this.lostTicks++;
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
      return rayWorld(eye, dir, d, this.boxes) >= d;
    });
  }

  private fight(self: SimState, foe: Foe): Command {
    const distance = flat(self, foe);
    const slot = this.chooseWeapon(self, distance);
    const eye = eyeOf(self);
    const chest = { x: foe.x, y: foe.y + foe.height * 0.62, z: foe.z };
    this.wander(foe);
    const offBy = this.turnTo(yawTo(eye, chest) + this.error.yaw, pitchTo(eye, chest) + this.error.pitch);

    let buttons = this.dance(self, foe, distance);
    const ready = this.seenTicks >= this.skill.reactionTicks && offBy < 0.03 + 0.3 / Math.max(distance, 1);
    if (ready && this.holdTrigger(self, slot)) { buttons |= Button.FIRE; }
    return this.command(buttons, slot);
  }

  private chooseWeapon(self: SimState, distance: number): number {
    if (distance < MELEE_DISTANCE) { return Slot.MELEE; }
    if (self.rifleAmmo > 0) { return Slot.RIFLE; }
    // A reload takes longer than drawing the pistol.
    return self.pistolAmmo > 0 ? Slot.PISTOL : Slot.RIFLE;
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
    // The pistol needs the trigger released between shots.
    return WEAPONS[slot]!.automatic || (self.cooldown === 0 && !self.triggerLatch);
  }

  /** Strafes around the opponent while keeping a comfortable distance. */
  private dance(self: SimState, foe: Foe, distance: number): number {
    if (this.strafeTicks-- <= 0) {
      this.strafe = this.random() < 0.5 ? -1 : 1;
      this.strafeTicks = 20 + Math.floor(this.random() * 45);
    }
    const dx = (foe.x - self.x) / Math.max(distance, 0.01);
    const dz = (foe.z - self.z) / Math.max(distance, 0.01);
    const closing = distance > FAR ? 1 : distance < NEAR && distance > MELEE_DISTANCE ? -0.8 : 0;
    const keys = keysToward(-dz * this.strafe + dx * closing, dx * this.strafe + dz * closing, this.yaw);
    return keys | (this.chance(this.skill.jumpChance) ? Button.JUMP : 0);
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

    const slot = self.rifleAmmo < WEAPONS[Slot.RIFLE]!.magazine || self.pistolAmmo > 4 ? Slot.RIFLE : Slot.PISTOL;
    if (this.lostTicks > TICK_RATE / 2 && ammoOf(self, slot) < WEAPONS[slot]!.magazine / 2) { buttons |= Button.RELOAD; }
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
    if (!this.skill.usesGrenade || self.frozen || self.grenades === 0 || !this.lastKnown) { return false; }
    const distance = flat(self, this.lastKnown);
    if (this.lostTicks < 15 || this.lostTicks > 2 * TICK_RATE || distance < GRENADE_MIN || distance > GRENADE_MAX) { return false; }
    // Throwing into a wall right in front would only hurt the bot itself.
    const dir = directionFrom(yawTo(self, this.lastKnown), lobPitch(distance) + 0.15);
    return rayWorld(eyeOf(self), dir, GRENADE_MIN, this.boxes) >= GRENADE_MIN;
  }

  private throwGrenade(self: SimState): Command {
    const target = this.lastKnown!;
    const offBy = this.turnTo(yawTo(self, target), lobPitch(flat(self, target)));
    const ready = offBy < 0.03 && self.slot === Slot.GRENADE && self.cooldown === 0;
    return this.command(ready ? Button.FIRE : 0, Slot.GRENADE);
  }

  private chance(perSecond: number): boolean { return this.random() < perSecond / TICK_RATE; }

  private command(buttons: number, slot: number): Command {
    return { buttons, slot, yaw: this.yaw, pitch: this.pitch };
  }
}
