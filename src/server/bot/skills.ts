import type { BotLevel } from "../../shared/bots.ts";
import { TICK_RATE } from "../../shared/constants.ts";

export interface Skill {
  /** Time between seeing the opponent and being allowed to shoot. */
  reactionTicks: number;
  /** Largest aiming error, in radians. */
  aimError: number;
  /** Extra error per m/s of the opponent's sideways speed, in radians. */
  trackingError: number;
  /** Fastest turn, in radians per second. */
  turnRate: number;
  /** Shortest and longest burst, in ticks of held trigger. */
  burst: readonly [number, number];
  pauseTicks: number;
  /** Chance per second of sliding while on the move, and of jumping in a fight. */
  slideChance: number;
  jumpChance: number;
  usesGrenade: boolean;
}

const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE);

export const SKILLS: Record<BotLevel, Skill> = {
  easy: {
    reactionTicks: ticks(0.65), aimError: 0.07, trackingError: 0.006, turnRate: 3,
    burst: [ticks(0.2), ticks(0.4)], pauseTicks: ticks(0.8), slideChance: 0, jumpChance: 0, usesGrenade: false,
  },
  normal: {
    reactionTicks: ticks(0.38), aimError: 0.042, trackingError: 0.004, turnRate: 5,
    burst: [ticks(0.3), ticks(0.7)], pauseTicks: ticks(0.45), slideChance: 0.3, jumpChance: 0.15, usesGrenade: true,
  },
  hard: {
    reactionTicks: ticks(0.22), aimError: 0.022, trackingError: 0.0025, turnRate: 9,
    burst: [ticks(0.6), ticks(1.2)], pauseTicks: ticks(0.2), slideChance: 0.6, jumpChance: 0.35, usesGrenade: true,
  },
};
