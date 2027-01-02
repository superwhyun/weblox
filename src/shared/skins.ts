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
/** The one skin a player picked for all weapons. Null means the normal look, and undefined means no pick was made. */
export type WantedSkin = SkinKey | null | undefined;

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

/** Keeps a pick that makes sense, out of anything. */
export const cleanWantedSkin = (value: unknown): WantedSkin => (value === null || isSkin(value) ? value : undefined);

/** Every skin owned for at least one weapon, in the order of SKINS. */
export const ownedKinds = (owned: OwnedSkins): SkinKey[] =>
  SKINS.map((s) => s.key).filter((key) => Object.values(owned).some((skins) => skins?.includes(key)));

/** The skin a player wears. A skin shows without being picked, and a pick that is no longer owned does not count. */
export function wornSkin(owned: OwnedSkins, wanted: WantedSkin): SkinKey | null {
  if (wanted === null) { return null; }
  const kinds = ownedKinds(owned);
  return wanted && kinds.includes(wanted) ? wanted : kinds[0] ?? null;
}

/** What one weapon shows of it. An NFT for a single weapon leaves the others as they are. */
export function skinFor(arm: number, owned: OwnedSkins, wanted: WantedSkin): SkinKey | null {
  const worn = wornSkin(owned, wanted);
  return worn && owned[arm]?.includes(worn) ? worn : null;
}

/** Skins travel as one number: 0 for none, otherwise the place in SKINS counted from 1. */
export const skinCode = (skin: SkinKey | null): number => SKINS.findIndex((s) => s.key === skin) + 1;

interface Dressed { primarySkin: number; secondarySkin: number; meleeSkin: number; }
/** What the weapon in a slot of the loadout wears. */
export function skinIn(slot: number, p: Dressed): SkinKey | null {
  const code = slot === Slot.PRIMARY ? p.primarySkin : slot === Slot.SECONDARY ? p.secondarySkin : slot === Slot.MELEE ? p.meleeSkin : 0;
  return SKINS[code - 1]?.key ?? null;
}
