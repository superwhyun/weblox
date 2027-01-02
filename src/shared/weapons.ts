import { Armor, ARMORS } from "./armor.ts";
import { TICK_RATE } from "./constants.ts";

/** Places in the loadout, one per number key. Each holds one weapon of its category. */
export const Slot = { PRIMARY: 0, SECONDARY: 1, MELEE: 2, UTILITY: 3 } as const;
export const SLOT_COUNT = 4;

/** Index into WEAPONS. */
export const Arm = {
  RIFLE: 0, PISTOL: 1, KNIFE: 2, GRENADE: 3, SHOTGUN: 4, SNIPER: 5, LAUNCHER: 6, SMG: 7, HAMMER: 8, SMOKE: 9, KATANA: 10, MEDKIT: 11, SHIELD: 12,
} as const;

const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE);

export interface WeaponSpec {
  label: string;
  /** What it is for, shown where weapons are chosen. */
  role: string;
  slot: number;
  kind: "gun" | "melee" | "grenade" | "rocket" | "heal" | "shield";
  automatic: boolean;
  /** Per bullet, per swing, or at the centre of an explosion. */
  damage: number;
  /** A blade with this has a second attack on the right button, which deals this much from behind and `damage` otherwise. */
  backstab?: number;
  /** Damage anywhere within the blast, for a weapon whose `damage` needs a direct hit. */
  splash?: number;
  /** Factor on walking speed while the weapon is in hand. Without it nothing changes. */
  carrySpeed?: number;
  /** Bullets per shot. */
  pellets: number;
  headMultiplier: number;
  range: number;
  cooldownTicks: number;
  /** Rounds, or for a shield the damage it can take in one round of the match. */
  magazine: number;
  reloadTicks: number;
  /** Cone half-angle in radians: standing still, plus extra while moving or airborne. */
  spread: number;
  moveSpread: number;
  airSpread: number;
  /** Right click magnifies the view by this much. 1 means the weapon has no sight. */
  zoom: number;
  /** A real scope fills the screen and removes the standing spread. Other sights only magnify. */
  scoped: boolean;
  /** Upward view kick per shot, in radians. Applied by the client only. */
  kick: number;
}

export const WEAPONS: readonly WeaponSpec[] = [
  {
    label: "돌격소총", role: "거리를 가리지 않는 연사", slot: Slot.PRIMARY, pellets: 1, zoom: 1.7, scoped: false, kind: "gun", automatic: true, damage: 17, headMultiplier: 1.6, range: 100,
    cooldownTicks: ticks(0.1), magazine: 30, reloadTicks: ticks(1.7),
    spread: 0.006, moveSpread: 0.012, airSpread: 0.03, kick: 0.007,
  },
  {
    label: "권총", role: "한 발씩 정확하게", slot: Slot.SECONDARY, pellets: 1, zoom: 1.4, scoped: false, kind: "gun", automatic: false, damage: 28, headMultiplier: 1.8, range: 100,
    cooldownTicks: ticks(0.17), magazine: 12, reloadTicks: ticks(1.2),
    spread: 0.002, moveSpread: 0.006, airSpread: 0.02, kick: 0.014,
  },
  {
    label: "단검", role: "F나 우클릭으로 등을 찌르면 150", slot: Slot.MELEE, pellets: 1, zoom: 1, scoped: false, kind: "melee", automatic: true, damage: 40, backstab: 150, headMultiplier: 1, range: 2.6,
    cooldownTicks: ticks(0.55), magazine: 0, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
  {
    label: "수류탄", role: "누르면 3초 신관, 떼면 던짐", slot: Slot.UTILITY, pellets: 1, zoom: 1, scoped: false, kind: "grenade", automatic: false, damage: 95, headMultiplier: 1, range: 0,
    cooldownTicks: ticks(0.6), magazine: 1, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
  {
    label: "산탄총", role: "코앞에서 가장 강함", slot: Slot.PRIMARY, pellets: 8, zoom: 1.25, scoped: false, kind: "gun", automatic: false,
    damage: 6, headMultiplier: 1.2, range: 40, cooldownTicks: ticks(0.95 / 3), magazine: 6, reloadTicks: ticks(2.2 / 3),
    spread: 0.075, moveSpread: 0.006, airSpread: 0.02, kick: 0.045,
  },
  {
    label: "저격총", role: "우클릭 조준, 머리는 한 방", slot: Slot.PRIMARY, pellets: 1, zoom: 3.6, scoped: true, kind: "gun", automatic: false,
    damage: 80, headMultiplier: 2, range: 100, cooldownTicks: ticks(1.3), magazine: 5, reloadTicks: ticks(2.6),
    spread: 0.05, moveSpread: 0.018, airSpread: 0.08, kick: 0.05,
  },
  {
    label: "로켓 발사기", role: "직격 100, 넓은 폭발 50", slot: Slot.PRIMARY, pellets: 1, zoom: 1.5, scoped: false, kind: "rocket", automatic: false,
    damage: 100, splash: 50, headMultiplier: 1, range: 0, cooldownTicks: ticks(0.5), magazine: 1, reloadTicks: ticks(1.8),
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0.04,
  },
  {
    label: "기관단총", role: "뛰면서 쏘는 근거리 연사", slot: Slot.SECONDARY, pellets: 1, zoom: 1.4, scoped: false, kind: "gun", automatic: true,
    damage: 11, headMultiplier: 1.3, range: 60, cooldownTicks: ticks(1 / 15), magazine: 24, reloadTicks: ticks(1.4),
    spread: 0.026, moveSpread: 0.002, airSpread: 0.008, kick: 0.005,
  },
  {
    label: "망치", role: "느리지만 길고 강한 한 방", slot: Slot.MELEE, pellets: 1, zoom: 1, scoped: false, kind: "melee", automatic: true,
    damage: 80, headMultiplier: 1, range: 3.2, cooldownTicks: ticks(1.1), magazine: 0, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
  {
    label: "연막탄", role: "7초 동안 시야 차단, 라운드당 1개", slot: Slot.UTILITY, pellets: 1, zoom: 1, scoped: false, kind: "grenade", automatic: false,
    damage: 0, headMultiplier: 1, range: 0, cooldownTicks: ticks(0.6), magazine: 1, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
  {
    label: "돌진검", role: "우클릭으로 보는 방향 돌진", slot: Slot.MELEE, pellets: 1, zoom: 1, scoped: false, kind: "melee", automatic: true,
    damage: 45, headMultiplier: 1, range: 2.8, cooldownTicks: ticks(0.6), magazine: 0, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
  {
    label: "회복 키트", role: "2.5초 동안 써서 40 회복, 2회", slot: Slot.UTILITY, pellets: 1, zoom: 1, scoped: false, kind: "heal", automatic: false,
    damage: 0, headMultiplier: 1, range: 0, cooldownTicks: ticks(0.5), magazine: 2, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
  {
    label: "방패", role: "들면 정면 방어, 라운드당 120", slot: Slot.SECONDARY, pellets: 1, zoom: 1, scoped: false, kind: "shield", automatic: false,
    damage: 0, carrySpeed: 0.6, headMultiplier: 1, range: 0, cooldownTicks: ticks(0.2), magazine: 120, reloadTicks: 0,
    spread: 0, moveSpread: 0, airSpread: 0, kick: 0,
  },
];

/** The fuse of a grenade burns from the moment the button goes down, in the hand or in the air. */
export const GRENADE_FUSE_TICKS = ticks(3);

/** The first-aid kit: one press starts it, and a hit or a weapon change stops it without using it up. */
export const HEAL_TICKS = ticks(2.5);
export const HEAL_AMOUNT = 40;

/** Delay before a freshly drawn weapon can fire. */
export const SWITCH_TICKS = ticks(0.2);
/** The dash of the katana, started with a right click: about 4.5 metres in a fifth of a second. */
export const DASH_TICKS = ticks(0.2);
export const DASH_SPEED = 22;
export const DASH_COOLDOWN_TICKS = ticks(3.5);

/** Time to raise a scope to the eye. Until then the shot is as wild as one from the hip. */
export const SCOPE_TICKS = ticks(0.25);

/** Everything a player brings: a weapon index for each number key, then an index into ARMORS. */
export type Loadout = readonly [primary: number, secondary: number, melee: number, utility: number, armor?: number];
export const ARMOR_SLOT = 4;
export const DEFAULT_LOADOUT: Loadout = [Arm.RIFLE, Arm.PISTOL, Arm.KNIFE, Arm.GRENADE, Armor.NONE];

/** What fits a slot, in the order it is offered. */
export const choicesFor = (slot: number): number[] => (slot === ARMOR_SLOT ? ARMORS.map((_, armor) => armor) : armsFor(slot));
export const armsFor = (slot: number): number[] => WEAPONS.flatMap((w, arm) => (w.slot === slot ? [arm] : []));

/** Makes a loadout out of anything. Whatever does not fit its slot becomes the standard choice. */
export function cleanLoadout(value: unknown): Loadout {
  const wanted: readonly unknown[] = Array.isArray(value) ? value : [];
  return DEFAULT_LOADOUT.map((standard, slot) =>
    choicesFor(slot).find((choice) => choice === wanted[slot]) ?? standard) as unknown as Loadout;
}
