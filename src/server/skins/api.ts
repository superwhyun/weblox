import express, { type Router } from "express";
import { SHOP_PATH, SKINS_PATH, type SkinsResponse } from "../../shared/skins.ts";
import type { AccountStore } from "../accounts/AccountStore.ts";
import { onError, tokenOf } from "../accounts/http.ts";
import type { SkinShop } from "./SkinShop.ts";
import type { WalletSkins } from "./WalletSkins.ts";

const UNAVAILABLE = 503;

export function skinApi(store: AccountStore, skins: Pick<WalletSkins, "of">, shop: Pick<SkinShop, "offers">): Router {
  const router = express.Router();
  router.get(SKINS_PATH, async (req, res) => {
    const me = store.findByToken(tokenOf(req));
    const wallet = me && store.walletOf(me.id);
    res.set("Cache-Control", "no-store");
    try {
      res.json({ owned: wallet ? await skins.of(wallet) : {} } satisfies SkinsResponse);
    } catch (error) {
      console.error("[skins] not read:", error instanceof Error ? error.message : error);
      res.status(UNAVAILABLE).json({ error: "skins not available" });
    }
  });
  router.get(SHOP_PATH, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      res.json(await shop.offers());
    } catch (error) {
      console.error("[skins] shop not read:", error instanceof Error ? error.message : error);
      res.status(UNAVAILABLE).json({ error: "shop not available" });
    }
  });
  router.use(onError);
  return router;
}
