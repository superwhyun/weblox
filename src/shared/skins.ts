import { Arm, Slot } from "./weapons.ts";

/**
 * What the attributes of a skin NFT may say. These words are written into NFTs that cannot be edited afterwards,
 * so never rename, reuse, or reorder one. Adding new ones at the end is fine.
 */
export const SKINS = [
  { key: "lava", label: "용암" },
  { key: "gold", label: "황금" },
  { key: "ice", label: "얼음" },
] as const;
export type SkinKey = (typeof SKINS)[number]["key"];

/** Tools are left out: a grenade and a smoke grenade have to be told apart at a glance. */
export const SKINNABLE: Readonly<Record<string, number>> = {
  rifle: Arm.RIFLE, shotgun: Arm.SHOTGUN, sniper: Arm.SNIPER, launcher: Arm.LAUNCHER,
  pistol: Arm.PISTOL, smg: Arm.SMG,
  knife: Arm.KNIFE, hammer: Arm.HAMMER, katana: Arm.KATANA,
};
/** An NFT with this instead of the name of a weapon fits all of them. */
export const EVERY_WEAPON = "all";

/** Skins that a player may use, by index into WEAPONS. */
export type OwnedSkins = Readonly<Partial<Record<number, readonly SkinKey[]>>>;
/** The player's pick for each weapon. Null means the normal look, and a missing weapon means no pick was made. */
export type WantedSkins = Readonly<Partial<Record<number, SkinKey | null>>>;

export const SKINS_PATH = "/api/skins";
export interface SkinsResponse { owned: OwnedSkins; }

export const SHOP_PATH = "/api/skins/shop";
export interface SkinOffer {
  skin: SkinKey;
  /** Index into WEAPONS, or null when it fits every weapon. */
  arm: number | null;
  /** In CGC, as exact text such as "5.000000". */
  price: string;
  soldOut: boolean;
}
/** `url` is the page where the NFTs are bought. The game never handles the payment. */
export interface ShopResponse { url: string; offers: SkinOffer[]; }

export const isSkin = (value: unknown): value is SkinKey => SKINS.some((s) => s.key === value);

/** Keeps the picks that make sense, out of anything. */
export function cleanWantedSkins(value: unknown): WantedSkins {
  if (typeof value !== "object" || value === null) { return {}; }
  const clean: Partial<Record<number, SkinKey | null>> = {};
  for (const arm of Object.values(SKINNABLE)) {
    const pick = (value as Record<number, unknown>)[arm];
    if (pick === null || isSkin(pick)) { clean[arm] = pick; }
  }
  return clean;
}

/** The skin a weapon wears. A skin shows without being picked, and a pick that is no longer owned does not count. */
export function skinFor(arm: number, owned: OwnedSkins, wanted: WantedSkins): SkinKey | null {
  const mine = owned[arm] ?? [];
  const pick = wanted[arm];
  if (pick === null) { return null; }
  return pick && mine.includes(pick) ? pick : mine[0] ?? null;
}

/** Skins travel as one number: 0 for none, otherwise the place in SKINS counted from 1. */
export const skinCode = (skin: SkinKey | null): number => SKINS.findIndex((s) => s.key === skin) + 1;

interface Dressed { primarySkin: number; secondarySkin: number; meleeSkin: number; }
/** What the weapon in a slot of the loadout wears. */
export function skinIn(slot: number, p: Dressed): SkinKey | null {
  const code = slot === Slot.PRIMARY ? p.primarySkin : slot === Slot.SECONDARY ? p.secondarySkin : slot === Slot.MELEE ? p.meleeSkin : 0;
  return SKINS[code - 1]?.key ?? null;
}
