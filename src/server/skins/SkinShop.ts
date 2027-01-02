import type { ShopResponse, SkinOffer } from "../../shared/skins.ts";
import { askNfts, readSkinNft } from "./nfts.ts";

/** Prices change rarely, and everyone who opens the menu asks for them. */
const KEEP_MS = 60_000;
const PRICE = /^\d+(\.\d+)?$/;

/** What the NFT shop of the reward server sells for this game. */
export class SkinShop {
  private known: { value: Promise<ShopResponse>; until: number } | null = null;

  constructor(private readonly apiUrl: string, private readonly gameId: string | null) {}

  offers(now = Date.now()): Promise<ShopResponse> {
    const url = new URL("/#nfts", this.apiUrl).href;
    if (!this.gameId) { return Promise.resolve({ url, offers: [] }); }
    if (this.known && this.known.until > now) { return this.known.value; }
    const value = this.ask(this.gameId).then((offers) => ({ url, offers }));
    const entry = { value, until: now + KEEP_MS };
    this.known = entry;
    value.catch(() => { if (this.known === entry) { this.known = null; } });
    return value;
  }

  private async ask(gameId: string): Promise<SkinOffer[]> {
    const nfts = await askNfts(`${this.apiUrl}/nfts?${new URLSearchParams({ gameId, saleOnly: "true", itemType: "weapon" })}`);
    return nfts.flatMap((nft) => {
      const read = readSkinNft(nft, gameId);
      const price = String(nft?.salePriceCgc ?? "");
      return read && PRICE.test(price) ? [{ ...read, price, soldOut: nft.remainingSupply === 0 }] : [];
    }).sort((a, b) => Number(a.price) - Number(b.price));
  }
}
