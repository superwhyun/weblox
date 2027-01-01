import express, { type ErrorRequestHandler, type Request, type Router } from "express";
import { RANKING_PATH, SIGN_IN_PATH, type RankingResponse, type SignInResponse } from "../../shared/accounts.ts";
import { cleanName } from "../names.ts";
import type { AccountStore } from "./AccountStore.ts";
import { RateLimit } from "./RateLimit.ts";

const TOP_COUNT = 10;
const WINDOW_MS = 10 * 60_000;
const NEW_ACCOUNTS_PER_WINDOW = 30;
const BAD_REQUEST = 400;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;

const tokenOf = (req: Request): string => /^Bearer (\S+)$/.exec(req.get("authorization") ?? "")?.[1] ?? "";

const onError: ErrorRequestHandler = (error, _req, res, _next) => {
  const status = Number(error?.status);
  const isClientFault = status >= BAD_REQUEST && status < SERVER_ERROR;
  if (!isClientFault) { console.error("[accounts]", error); }
  res.status(isClientFault ? status : SERVER_ERROR).json({ error: isClientFault ? "bad request" : "server error" });
};

export function accountApi(store: AccountStore, newAccountLimit = NEW_ACCOUNTS_PER_WINDOW): Router {
  const router = express.Router();
  const newAccounts = new RateLimit(newAccountLimit, WINDOW_MS);

  /** Signs in with the key in the header and updates the nickname. Without a known key, makes an account. */
  router.post(SIGN_IN_PATH, express.json({ limit: "1kb" }), (req, res) => {
    const name = cleanName(req.body?.name);
    const token = tokenOf(req);
    const known = store.findByToken(token);
    if (known) {
      const account = known.name === name ? known : store.rename(known.id, name);
      res.json({ token, account: store.summarize(account) } satisfies SignInResponse);
      return;
    }
    if (!newAccounts.allow(req.ip ?? "")) {
      res.status(TOO_MANY_REQUESTS).json({ error: "too many new accounts" });
      return;
    }
    const made = store.create(name);
    res.json({ token: made.token, account: store.summarize(made.account) } satisfies SignInResponse);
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
