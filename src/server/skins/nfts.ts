import { EVERY_WEAPON, isSkin, SKINNABLE, type SkinKey } from "../../shared/skins.ts";

const TIMEOUT_MS = 5_000;
/** A skin is a cosmetic. "weapon" counts too, because an approved NFT can never change its type. */
const ITEM_TYPES = new Set(["cosmetic", "weapon"]);
const word = (value: unknown): string => (typeof value === "string" ? value.trim().toLowerCase() : "");

export async function askNfts(url: string): Promise<any[]> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) { throw new Error(`the NFT server answered ${response.status}`); }
  const { nfts } = await response.json() as { nfts?: unknown };
  if (!Array.isArray(nfts)) { throw new Error("the NFT server sent no list"); }
  return nfts;
}

/**
 * The skin an NFT stands for, and the weapon it fits, or null for every weapon. Undefined for any other NFT.
 * Only NFTs of this game count, because anyone may write "gold" into the NFTs of another game.
 */
export function readSkinNft(nft: any, gameId: string): { skin: SkinKey; arm: number | null } | undefined {
  const skin = word(nft?.attributes?.skin);
  const weapon = word(nft?.attributes?.weapon);
  if (nft?.gameId !== gameId || !ITEM_TYPES.has(nft.itemType) || !isSkin(skin)) { return undefined; }
  if (weapon === EVERY_WEAPON) { return { skin, arm: null }; }
  return Object.hasOwn(SKINNABLE, weapon) ? { skin, arm: SKINNABLE[weapon]! } : undefined;
}

export const armsOf = (arm: number | null): number[] => (arm === null ? Object.values(SKINNABLE) : [arm]);
