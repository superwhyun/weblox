import { EVERY_WEAPON, isSkin, SKINNABLE, SKINS, type OwnedSkins, type SkinKey } from "../../shared/skins.ts";

const TIMEOUT_MS = 5_000;
/** Covers the menu and the start of a match right after it, without hiding a sale for long. */
const KEEP_MS = 15_000;

const word = (value: unknown): string => (typeof value === "string" ? value.trim().toLowerCase() : "");

/** Only NFTs of this game count, because anyone may write "gold" into the NFTs of another game. */
function skinsIn(nfts: readonly any[], gameId: string): OwnedSkins {
  const found = new Map<number, Set<SkinKey>>();
  for (const nft of nfts) {
    const skin = word(nft?.attributes?.skin);
    const weapon = word(nft?.attributes?.weapon);
    if (nft?.gameId !== gameId || nft.itemType !== "weapon" || !(Number(nft.balance) > 0) || !isSkin(skin)) { continue; }
    const arms = weapon === EVERY_WEAPON ? Object.values(SKINNABLE) : Object.hasOwn(SKINNABLE, weapon) ? [SKINNABLE[weapon]!] : [];
    for (const arm of arms) { found.set(arm, (found.get(arm) ?? new Set()).add(skin)); }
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
    const response = await fetch(`${this.apiUrl}/wallets/${encodeURIComponent(wallet)}/nfts?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) { throw new Error(`the NFT server answered ${response.status}`); }
    const { nfts } = await response.json() as { nfts?: unknown };
    if (!Array.isArray(nfts)) { throw new Error("the NFT server sent no list"); }
    return skinsIn(nfts, gameId);
  }
}
