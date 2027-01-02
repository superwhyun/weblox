import { SKINS, type OwnedSkins, type SkinKey } from "../../shared/skins.ts";
import { armsOf, askNfts, readSkinNft } from "./nfts.ts";

/** Covers the menu and the start of a match right after it, without hiding a sale for long. */
const KEEP_MS = 15_000;

function skinsIn(nfts: readonly any[], gameId: string): OwnedSkins {
  const found = new Map<number, Set<SkinKey>>();
  for (const nft of nfts) {
    const read = readSkinNft(nft, gameId);
    if (!read || !(Number(nft.balance) > 0)) { continue; }
    for (const arm of armsOf(read.arm)) { found.set(arm, (found.get(arm) ?? new Set()).add(read.skin)); }
  }
  return Object.fromEntries([...found].map(([arm, skins]) => [arm, SKINS.map((s) => s.key).filter((key) => skins.has(key))]));
}

/** The weapon skins whose NFTs a wallet holds right now. */
export class WalletSkins {
  private known: ReadonlyMap<string, { value: Promise<OwnedSkins>; until: number }> = new Map();

  /** Without a game ID there is no telling which NFTs are ours, so nobody has any skins. */
  constructor(private readonly apiUrl: string, private readonly gameId: string | null) {}

  /** Rejects when the answer cannot be had. That is not the same as having no skins. */
  of(wallet: string, now = Date.now()): Promise<OwnedSkins> {
    if (!this.gameId) { return Promise.resolve({}); }
    const recent = this.known.get(wallet);
    if (recent && recent.until > now) { return recent.value; }
    const value = this.ask(wallet, this.gameId);
    this.known = new Map([...[...this.known].filter(([, k]) => k.until > now), [wallet, { value, until: now + KEEP_MS }]]);
    value.catch(() => { this.known = new Map([...this.known].filter(([, k]) => k.value !== value)); });
    return value;
  }

  private async ask(wallet: string, gameId: string): Promise<OwnedSkins> {
    const query = new URLSearchParams({ gameId, itemType: "weapon" });
    const nfts = await askNfts(`${this.apiUrl}/wallets/${encodeURIComponent(wallet)}/nfts?${query}`);
    return skinsIn(nfts, gameId);
  }
}
