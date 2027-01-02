import { Arm } from "./weapons.ts";

/**
 * What the attributes of a skin NFT may say. These words are written into NFTs that cannot be edited afterwards,
 * so never rename or reuse one. Adding new ones is fine.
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
