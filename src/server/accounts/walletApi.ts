import express, { type Router } from "express";
import type { SignInResponse } from "../../shared/accounts.ts";
import {
  WALLET_CHALLENGE_PATH, WALLET_LOGIN_PATH, WALLET_LOGOUT_PATH, WALLET_PATH, type ChallengeResponse, type WalletResponse,
} from "../../shared/rewards.ts";
import { cleanName } from "../names.ts";
import type { AccountStore } from "./AccountStore.ts";
import { onError, tokenOf } from "./http.ts";
import { RateLimit } from "./RateLimit.ts";
import type { WalletLogin } from "./WalletLogin.ts";

const WINDOW_MS = 10 * 60_000;
const CHALLENGES_PER_WINDOW = 60;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const CONFLICT = 409;
const TOO_MANY_REQUESTS = 429;
const NO_CONTENT = 204;

export function walletApi(store: AccountStore, login: WalletLogin, challengeLimit = CHALLENGES_PER_WINDOW): Router {
  const router = express.Router();
  const challenges = new RateLimit(challengeLimit, WINDOW_MS);
  const json = express.json({ limit: "2kb" });

  router.get(WALLET_PATH, (req, res) => {
    const me = store.findByToken(tokenOf(req));
    res.set("Cache-Control", "no-store").json({
      rewardsOn: store.rewardsOn,
      address: me && store.walletOf(me.id),
      rewards: me ? store.rewards.recent(me.id) : [],
    } satisfies WalletResponse);
  });

  router.post(WALLET_CHALLENGE_PATH, json, (req, res) => {
    const origin = req.get("origin");
    if (!login.isTrusted(origin)) { res.status(FORBIDDEN).json({ error: "origin not allowed" }); return; }
    if (!challenges.allow(req.ip ?? "")) { res.status(TOO_MANY_REQUESTS).json({ error: "too many requests" }); return; }
    const challenge = login.challenge(req.body?.address, origin);
    if (!challenge) { res.status(BAD_REQUEST).json({ error: "not a wallet address" }); return; }
    res.json(challenge satisfies ChallengeResponse);
  });

  /** Opens the wallet's account. A wallet seen for the first time joins the nickname account in use. */
  router.post(WALLET_LOGIN_PATH, json, async (req, res) => {
    const wallet = await login.verify(req.body?.nonce, req.body?.signature);
    if (!wallet) { res.status(UNAUTHORIZED).json({ error: "signature not accepted" }); return; }
    const { token, account } = store.openWallet(wallet, tokenOf(req), cleanName(req.body?.name));
    res.json({ token, account: store.summarize(account) } satisfies SignInResponse);
  });

  /** Only with a wallet, because a nickname account has no other way back in. */
  router.post(WALLET_LOGOUT_PATH, (req, res) => {
    const token = tokenOf(req);
    const me = store.findByToken(token);
    if (me && store.walletOf(me.id) === null) { res.status(CONFLICT).json({ error: "no wallet" }); return; }
    store.revoke(token);
    res.sendStatus(NO_CONTENT);
  });

  router.use(onError);
  return router;
}
