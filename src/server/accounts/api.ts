import express, { type Router } from "express";
import { ACCOUNT_PATH, RANKING_PATH, type AccountResponse, type RankingResponse } from "../../shared/accounts.ts";
import { cleanName } from "../names.ts";
import type { AccountStore } from "./AccountStore.ts";
import { onError, tokenOf } from "./http.ts";

const TOP_COUNT = 10;

export function accountApi(store: AccountStore): Router {
  const router = express.Router();

  /** Called before every game. Updates the member's nickname. Guests just play under the name they typed. */
  router.post(ACCOUNT_PATH, express.json({ limit: "1kb" }), (req, res) => {
    const me = store.findByToken(tokenOf(req));
    const name = cleanName(req.body?.name);
    const account = me && (me.name === name ? me : store.rename(me.id, name));
    res.json({ account: account && store.summarize(account) } satisfies AccountResponse);
  });

  router.get(RANKING_PATH, (req, res) => {
    const me = store.findByToken(tokenOf(req));
    res.set("Cache-Control", "no-store").json({
      top: store.top(TOP_COUNT, me?.id ?? null),
      me: me && store.summarize(me),
    } satisfies RankingResponse);
  });

  router.use(onError);
  return router;
}
