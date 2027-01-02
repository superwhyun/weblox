import express, { type Router } from "express";
import { SKINS_PATH, type SkinsResponse } from "../../shared/skins.ts";
import type { AccountStore } from "../accounts/AccountStore.ts";
import { onError, tokenOf } from "../accounts/http.ts";
import type { WalletSkins } from "./WalletSkins.ts";

const UNAVAILABLE = 503;

export function skinApi(store: AccountStore, skins: Pick<WalletSkins, "of">): Router {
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
  router.use(onError);
  return router;
}
