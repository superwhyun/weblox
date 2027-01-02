import type { Box } from "./arena.ts";
import { Armor, armorOf } from "./armor.ts";
import { Button, has } from "./buttons.ts";
import {
  AIR_ACCEL, CEILING, CROUCH_HEIGHT, CROUCH_SPEED, EYE_OFFSET, GRAVITY, GROUND_ACCEL, JUMP_SPEED, MAX_FALL_SPEED,
  PLAYER_HALF_WIDTH as HALF, SLIDE_COOLDOWN_TICKS, SLIDE_DRAG, SLIDE_MIN_SPEED, SLIDE_SPEED, SLIDE_TICKS,
  STAND_HEIGHT, STEP_HEIGHT, WALK_SPEED,
} from "./constants.ts";
import { moveAxis, overlapsAny } from "./collision.ts";
import { directionFrom, type Vec3 } from "./vec.ts";
import {
  Arm, ARMOR_SLOT, DASH_COOLDOWN_TICKS, DASH_SPEED, DASH_TICKS, DEFAULT_LOADOUT, GRENADE_FUSE_TICKS, HEAL_TICKS, SCOPE_TICKS, Slot, SLOT_COUNT, SWITCH_TICKS, WEAPONS, type Loadout, type WeaponSpec,
} from "./weapons.ts";

/** Everything the shared step reads or writes. Structural, so it fits both the schema and a plain copy. */
export interface SimState extends Vec3 {
  vx: number; vy: number; vz: number;
  height: number;
  grounded: boolean;
  slideTicks: number;
  slideCooldown: number;
  slideLatch: boolean;
  alive: boolean;
  frozen: boolean;
  slot: number;
  /** The weapon carried in each slot. */
  primary: number;
  secondary: number;
  melee: number;
  utility: number;
  primaryAmmo: number;
  secondaryAmmo: number;
  utilities: number;
  scopeTicks: number;
  /** Index into ARMORS. */
  armor: number;
  /** Below full HP. Kept by the server, because the step never sees HP itself. */
  hurt: boolean;
  /** Progress of a first-aid kit from 0 to 1. */
  healing: number;
  /** Slot taken in hand for a moment by a quick key, or 0. The primary slot is 0 too, but is never borrowed. */
  quick: number;
  /** The borrowed weapon has struck, and only its cooldown is left. */
  quickDone: boolean;
  quickLatch: boolean;
  /** How long a live grenade has been held, or 0. */
  cookTicks: number;
  dashTicks: number;
  dashCooldown: number;
  dashLatch: boolean;
  cooldown: number;
  reloadTicks: number;
  triggerLatch: boolean;
  shotSeq: number;
}

/** Fields the client reconciler mirrors. Must list every SimState key. */
export const SIM_FIELDS = [
  "x", "y", "z", "vx", "vy", "vz", "height", "grounded", "slideTicks", "slideCooldown", "slideLatch",
  "alive", "frozen", "slot", "primary", "secondary", "melee", "utility",
  "primaryAmmo", "secondaryAmmo", "utilities", "scopeTicks", "armor", "hurt", "healing",
  "quick", "quickDone", "quickLatch", "cookTicks", "dashTicks", "dashCooldown", "dashLatch", "cooldown", "reloadTicks",
  "triggerLatch", "shotSeq",
] as const satisfies readonly (keyof SimState)[];

export interface Command { buttons: number; yaw: number; pitch: number; slot: number; }

export type Action = { kind: WeaponSpec["kind"]; arm: number; seq: number; /** Ticks left on a grenade when it leaves the hand. */ fuse?: number; /** The second attack of the knife. */ stab?: true };

export const eyeOf = (s: Vec3 & { height: number }): Vec3 =>
  ({ x: s.x, y: s.y + s.height - EYE_OFFSET, z: s.z });

/** Full weapons for a loadout. */
export const armedWith = (loadout: Loadout) => ({
  primary: loadout[Slot.PRIMARY], secondary: loadout[Slot.SECONDARY], melee: loadout[Slot.MELEE], utility: loadout[Slot.UTILITY],
  primaryAmmo: WEAPONS[loadout[Slot.PRIMARY]]!.magazine, secondaryAmmo: WEAPONS[loadout[Slot.SECONDARY]]!.magazine, utilities: WEAPONS[loadout[Slot.UTILITY]]!.magazine,
  armor: loadout[ARMOR_SLOT] ?? Armor.NONE, hurt: false, healing: 0,
  quick: 0, quickDone: false, quickLatch: false, cookTicks: 0,
  scopeTicks: 0, dashTicks: 0, dashCooldown: 0, dashLatch: false, cooldown: 0, reloadTicks: 0, triggerLatch: false,
});

/** Values a player starts every round with, apart from position. */
export const freshLoadout = (loadout: Loadout = DEFAULT_LOADOUT) => ({
  vx: 0, vy: 0, vz: 0, height: STAND_HEIGHT, grounded: false,
  slideTicks: 0, slideCooldown: 0, slideLatch: false, alive: true, frozen: false,
  slot: Slot.PRIMARY as number, ...armedWith(loadout),
});

/**
 * The one simulation step. The server runs it per received input and the client
 * runs it to predict and replay, so it must depend only on its arguments.
 * Mutates `s`, as the Colyseus reconciler requires, and returns the attack it triggered.
 */
export function stepPlayer(s: SimState, cmd: Command, dt: number, boxes: readonly Box[]): Action | null {
  if (!s.alive) { return null; }
  stepMovement(s, cmd, dt, boxes);
  return stepWeapons(s, cmd);
}

function stepMovement(s: SimState, cmd: Command, dt: number, boxes: readonly Box[]): void {
  const buttons = s.frozen ? 0 : cmd.buttons;
  updateDash(s, buttons, cmd);
  const slideHeld = has(buttons, Button.SLIDE);
  const carrySpeed = carrySpeedOf(s);

  // A shield is too bulky to slide with, but its bearer can still crouch.
  if (s.dashTicks === 0) { updateSlide(s, slideHeld && carrySpeed === 1); }
  const crouching = s.slideTicks > 0 || (slideHeld && s.grounded);
  updateHeight(s, crouching, boxes);
  if (s.dashTicks > 0) {
    // Keeps the direction it started in.
  } else if (s.slideTicks > 0) {
    const drag = Math.max(0, 1 - SLIDE_DRAG * dt);
    s.vx *= drag;
    s.vz *= drag;
  } else {
    accelerate(s, buttons, cmd.yaw, (s.height < STAND_HEIGHT ? CROUCH_SPEED : WALK_SPEED) * armorOf(s.armor).speed * carrySpeed, dt);
  }

  const wasGrounded = s.grounded;
  const dashing = s.dashTicks > 0;
  let leftGround = dashing && s.vy > 0;
  if (wasGrounded && !dashing && has(buttons, Button.JUMP)) {
    s.vy = JUMP_SPEED;
    leftGround = true;
    if (s.slideTicks > 0) { endSlide(s); }
  }
  // A dash flies straight, without falling.
  s.vy = dashing ? s.vy : Math.max(s.vy - GRAVITY * dt, -MAX_FALL_SPEED);

  moveHorizontal(s, dt, wasGrounded && !leftGround, boxes);
  moveVertical(s, dt, wasGrounded && !leftGround, boxes);
}

/**
 * One press of the right button gives one dash where the player looks, with the katana in hand
 * or while the quick melee key is down. It leaves no speed behind when it ends.
 */
function updateDash(s: SimState, buttons: number, cmd: Command): void {
  if (s.dashCooldown > 0) { s.dashCooldown--; }
  if (s.dashTicks > 0 && --s.dashTicks === 0) {
    const keep = Math.min(1, (WALK_SPEED * armorOf(s.armor).speed) / Math.max(Math.hypot(s.vx, s.vz), 0.01));
    s.vx *= keep;
    s.vz *= keep;
    s.vy = 0;
  }
  const inHand = s.slot === Slot.MELEE && s.quick === 0;
  const wanted = s.melee === Arm.KATANA && s.cookTicks === 0 && has(buttons, Button.AIM)
    && (inHand || has(buttons, Button.QUICK_MELEE));
  const pressed = wanted && !s.dashLatch;
  s.dashLatch = wanted;
  if (!pressed || s.dashCooldown > 0) { return; }
  if (s.slideTicks > 0) { endSlide(s); }
  // On the ground, looking down must not shorten the dash.
  const dir = directionFrom(cmd.yaw, s.grounded ? Math.max(0, cmd.pitch) : cmd.pitch);
  const speed = DASH_SPEED * armorOf(s.armor).speed;
  s.vx = dir.x * speed;
  s.vy = dir.y * speed;
  s.vz = dir.z * speed;
  s.dashTicks = DASH_TICKS;
  s.dashCooldown = DASH_COOLDOWN_TICKS;
}

function endSlide(s: SimState): void {
  s.slideTicks = 0;
  s.slideCooldown = SLIDE_COOLDOWN_TICKS;
}

/** A press made in the air is kept, so holding the key slides on landing. One press gives one slide. */
function updateSlide(s: SimState, held: boolean): void {
  if (s.slideCooldown > 0) { s.slideCooldown--; }
  if (!held) { s.slideLatch = false; }
  const speed = Math.hypot(s.vx, s.vz);

  if (s.slideTicks > 0) {
    s.slideTicks--;
    if (!held || s.slideTicks === 0 || speed < SLIDE_MIN_SPEED) { endSlide(s); }
    return;
  }
  if (!held || s.slideLatch || !s.grounded || s.slideCooldown > 0) { return; }
  s.slideLatch = true;
  if (speed < SLIDE_MIN_SPEED) { return; }
  const boost = Math.max(speed, SLIDE_SPEED * armorOf(s.armor).speed) / speed;
  s.vx *= boost;
  s.vz *= boost;
  s.slideTicks = SLIDE_TICKS;
}

function updateHeight(s: SimState, crouching: boolean, boxes: readonly Box[]): void {
  if (crouching) { s.height = CROUCH_HEIGHT; return; }
  if (s.height < STAND_HEIGHT && !overlapsAny(s, HALF, STAND_HEIGHT, boxes)) { s.height = STAND_HEIGHT; }
}

function accelerate(s: SimState, buttons: number, yaw: number, maxSpeed: number, dt: number): void {
  const forward = Number(has(buttons, Button.FORWARD)) - Number(has(buttons, Button.BACK));
  const right = Number(has(buttons, Button.RIGHT)) - Number(has(buttons, Button.LEFT));
  const moving = forward !== 0 || right !== 0;
  // Airborne without input keeps its momentum.
  if (!s.grounded && !moving) { return; }

  const scale = moving ? 1 / Math.hypot(forward, right) : 0;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // In the air, speed gained from a slide may be steered but is not braked away.
  const speed = s.grounded ? maxSpeed : Math.max(maxSpeed, Math.hypot(s.vx, s.vz));
  const dx = (-sin * forward + cos * right) * scale * speed - s.vx;
  const dz = (-cos * forward - sin * right) * scale * speed - s.vz;
  const gap = Math.hypot(dx, dz);
  const limit = (s.grounded ? GROUND_ACCEL : AIR_ACCEL) * dt;
  const k = gap > limit ? limit / gap : 1;
  s.vx += dx * k;
  s.vz += dz * k;
}

function moveHorizontal(s: SimState, dt: number, canStep: boolean, boxes: readonly Box[]): void {
  const dx = s.vx * dt;
  const dz = s.vz * dt;
  const start = { x: s.x, y: s.y, z: s.z };
  let blockedX = moveAxis(s, "x", dx, HALF, s.height, boxes);
  let blockedZ = moveAxis(s, "z", dz, HALF, s.height, boxes);

  if (canStep && (blockedX || blockedZ)) {
    // Retry from one step higher, and keep that path only if it gets further.
    const up = { ...start };
    moveAxis(up, "y", STEP_HEIGHT, HALF, s.height, boxes);
    const upBlockedX = moveAxis(up, "x", dx, HALF, s.height, boxes);
    const upBlockedZ = moveAxis(up, "z", dz, HALF, s.height, boxes);
    moveAxis(up, "y", start.y - up.y, HALF, s.height, boxes);
    const flat = Math.hypot(s.x - start.x, s.z - start.z);
    if (Math.hypot(up.x - start.x, up.z - start.z) > flat + 1e-6) {
      s.x = up.x; s.y = up.y; s.z = up.z;
      blockedX = upBlockedX;
      blockedZ = upBlockedZ;
    }
  }
  if (blockedX) { s.vx = 0; }
  if (blockedZ) { s.vz = 0; }
}

function moveVertical(s: SimState, dt: number, snapDown: boolean, boxes: readonly Box[]): void {
  const falling = s.vy <= 0;
  if (s.y + s.vy * dt > CEILING) { s.vy = Math.max(0, (CEILING - s.y) / dt); }
  if (moveAxis(s, "y", s.vy * dt, HALF, s.height, boxes)) {
    s.grounded = falling;
    s.vy = 0;
    return;
  }
  s.grounded = false;
  if (!snapDown) { return; }
  // Walking down stairs: stay on the ground instead of hopping off every step.
  const y = s.y;
  if (moveAxis(s, "y", -STEP_HEIGHT, HALF, s.height, boxes)) {
    s.grounded = true;
    s.vy = 0;
  } else {
    s.y = y;
  }
}

export const ammoOf = (s: SimState, slot: number): number =>
  slot === Slot.PRIMARY ? s.primaryAmmo : slot === Slot.SECONDARY ? s.secondaryAmmo : slot === Slot.UTILITY ? s.utilities : 0;

export const loadoutOf = (s: SimState): Loadout => [s.primary, s.secondary, s.melee, s.utility, s.armor];
/** Slot of the weapon in hand, which a quick key may have borrowed. */
export const handOf = (s: SimState): number => s.quick || s.slot;
/** Index of the weapon in hand. */
export const armOf = (s: SimState): number => loadoutOf(s)[handOf(s)] ?? s.primary;
/** A broken shield no longer weighs anything. */
const carrySpeedOf = (s: SimState): number => (ammoOf(s, handOf(s)) > 0 ? WEAPONS[armOf(s)]!.carrySpeed ?? 1 : 1);
/** True once the sight of the weapon in hand is at the eye. */
export const isScoped = (s: SimState): boolean => s.scopeTicks >= SCOPE_TICKS;

function setAmmo(s: SimState, slot: number, value: number): void {
  if (slot === Slot.PRIMARY) { s.primaryAmmo = value; }
  if (slot === Slot.SECONDARY) { s.secondaryAmmo = value; }
  if (slot === Slot.UTILITY) { s.utilities = value; }
}

function stepWeapons(s: SimState, cmd: Command): Action | null {
  if (s.cooldown > 0) { s.cooldown--; }
  if (s.frozen) { s.quick = 0; s.cookTicks = 0; }
  // A live grenade has to leave the hand before anything else can be taken out.
  if (s.cookTicks > 0) { return stepCooking(s, cmd.buttons); }
  if (cmd.slot !== s.slot && cmd.slot >= 0 && cmd.slot < SLOT_COUNT) {
    s.slot = cmd.slot;
    putAway(s, 0);
    // A button held down for the sight of the last gun is not a dash.
    s.dashLatch = has(cmd.buttons, Button.AIM);
    s.cooldown = Math.max(s.cooldown, SWITCH_TICKS);
  }
  stepQuick(s, cmd.buttons);

  const arm = armOf(s);
  const weapon = WEAPONS[arm]!;
  if (s.reloadTicks > 0) {
    s.reloadTicks--;
    if (s.reloadTicks === 0) { setAmmo(s, handOf(s), weapon.magazine); }
  }

  const aiming = weapon.zoom > 1 && s.reloadTicks === 0 && !s.frozen && has(cmd.buttons, Button.AIM);
  s.scopeTicks = aiming ? Math.min(SCOPE_TICKS, s.scopeTicks + 1) : 0;

  const trigger = has(cmd.buttons, Button.FIRE);
  const stab = weapon.backstab !== undefined && (s.quick > 0 || (!trigger && has(cmd.buttons, Button.AIM)));
  const pressed = s.quick > 0 ? !s.quickDone : stab || (trigger && (weapon.automatic || !s.triggerLatch));
  if (!trigger) { s.triggerLatch = false; }
  if (weapon.kind === "heal") { return stepHealing(s, arm, pressed); }
  if (s.frozen || s.reloadTicks > 0 || weapon.kind === "shield") { return null; }

  const ammo = ammoOf(s, handOf(s));
  if (weapon.reloadTicks > 0 && ammo < weapon.magazine && (has(cmd.buttons, Button.RELOAD) || ammo === 0)) {
    s.reloadTicks = weapon.reloadTicks;
    return null;
  }
  if (!pressed || s.cooldown > 0) { return null; }
  if (weapon.kind !== "melee" && ammo === 0) { return null; }
  markUsed(s);
  if (arm === Arm.GRENADE) { s.cookTicks = 1; return null; }
  const action = attackWith(s, arm);
  return stab ? { ...action, stab } : action;
}

/** Uses up one round and starts the cooldown. */
function attackWith(s: SimState, arm: number): Action {
  const weapon = WEAPONS[arm]!;
  if (weapon.kind !== "melee") { setAmmo(s, handOf(s), ammoOf(s, handOf(s)) - 1); }
  s.cooldown = weapon.cooldownTicks;
  s.shotSeq = (s.shotSeq + 1) & 0xffff;
  return { kind: weapon.kind, arm, seq: s.shotSeq };
}

/** One press of the trigger, or of a quick key, has been answered. */
function markUsed(s: SimState): void {
  if (s.quick > 0) { s.quickDone = true; } else { s.triggerLatch = true; }
}

/** Takes something else in hand for a moment (`quick` is a slot), or nothing (0). Whatever was going on stops. */
function putAway(s: SimState, quick: number): void {
  s.quick = quick;
  s.quickDone = false;
  s.reloadTicks = 0;
  s.scopeTicks = 0;
  s.healing = 0;
}

/**
 * The quick keys. The borrowed weapon strikes as soon as the cooldown allows, and the old one
 * is back once the cooldown after that is over, so a quick attack is never faster than a normal one.
 */
function stepQuick(s: SimState, buttons: number): void {
  if (!has(buttons, Button.QUICK_UTILITY)) { s.quickLatch = false; }
  if (s.frozen) { return; }
  if (s.quick > 0 && s.quickDone && s.cooldown === 0 && s.healing === 0) {
    s.quick = 0;
    // A shield has to be raised again. Guns are ready at once.
    if (armOf(s) === Arm.SHIELD) { s.cooldown = WEAPONS[Arm.SHIELD]!.cooldownTicks; }
  }
  // Shooting calls off a quick first-aid kit.
  if (s.quick > 0 && s.healing > 0 && has(buttons, Button.FIRE) && !s.triggerLatch) { putAway(s, 0); }

  if (has(buttons, Button.QUICK_MELEE) && s.quick !== Slot.MELEE) { putAway(s, Slot.MELEE); return; }
  const wanted = has(buttons, Button.QUICK_UTILITY) && !s.quickLatch;
  if (!wanted || s.quick > 0 || s.healing > 0) { return; }
  s.quickLatch = true;
  const useful = s.utilities > 0 && (WEAPONS[s.utility]!.kind !== "heal" || s.hurt);
  if (useful) { putAway(s, Slot.UTILITY); }
}

/** Holds a live grenade until the button is released, or until it goes off in the hand. */
function stepCooking(s: SimState, buttons: number): Action | null {
  const held = has(buttons, s.quick > 0 ? Button.QUICK_UTILITY : Button.FIRE);
  if (held && s.cookTicks < GRENADE_FUSE_TICKS) { s.cookTicks++; return null; }
  const fuse = GRENADE_FUSE_TICKS - s.cookTicks;
  s.cookTicks = 0;
  return { ...attackWith(s, Arm.GRENADE), fuse };
}

/** Goes on by itself once started. The player may walk meanwhile, but not shoot. The server adds the HP. */
function stepHealing(s: SimState, arm: number, pressed: boolean): Action | null {
  if (s.frozen || !s.hurt || s.utilities === 0) { s.healing = 0; s.quickDone = true; return null; }
  if (s.healing === 0) {
    if (!pressed || s.cooldown > 0) { return null; }
    markUsed(s);
  }
  // Counted in whole ticks, so that adding up fractions cannot make it a tick late.
  const done = Math.round(s.healing * HEAL_TICKS) + 1;
  s.healing = done / HEAL_TICKS;
  if (done < HEAL_TICKS) { return null; }
  s.healing = 0;
  s.utilities--;
  s.cooldown = WEAPONS[arm]!.cooldownTicks;
  return { kind: "heal", arm, seq: s.shotSeq };
}
