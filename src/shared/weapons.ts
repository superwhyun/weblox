import { TICK_RATE } from "./constants.ts";

export const Slot = { RIFLE: 0, PISTOL: 1, MELEE: 2, GRENADE: 3 } as const;
export const SLOT_COUNT = 4;

const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE);

export interface WeaponSpec {
  label: string;
  kind: "gun" | "melee" | "grenade";
  automatic: boolean;
  damage: number;
  headMultiplier: number;
  range: number;
  cooldownTicks: number;
  magazine: number;
  reloadTicks: number;
  /** Cone half-angle in radians: standing still, plus extra while moving or airborne. */
  spread: number;
  moveSpread: number;
  airSpread: number;
  /** Upward view kick per shot, in radians. Applied by the client only. */
  kick: number;
}

export const WEAPONS: readonly WeaponSpec[] = [
  {
    label: "돌격소총", kind: "gun", automatic: true, damage: 17, headMultiplier: 1.6, range: 100,
    cooldownTicks: ticks(0.1), magazine: 30, reloadTicks: ticks(1.7),
    spread: 0.006, moveSpread: 0.012, airSpread: 0.03, kick: 0.007,
  },
  {
    label: "권총", kind: "gun", automatic: false, damage: 28, headMultiplier: 1.8, range: 100,
    cooldownTicks: ticks(0.17), magazine: 12, reloadTicks: ticks(1.2),
    spread: 0.002, moveSpread: 0.006, airSpread: 0.02, kick: 0.014,
  },
  {
    label: "단검", kind: "melee", automatic: true, damage: 50, headMultiplier: 1, range: 2.6,
    cooldownTicks: ticks(0.55), magazine: 0, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
  {
    label: "수류탄", kind: "grenade", automatic: false, damage: 95, headMultiplier: 1, range: 0,
    cooldownTicks: ticks(0.6), magazine: 1, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
];

/** Delay before a freshly drawn weapon can fire. */
export const SWITCH_TICKS = ticks(0.2);
