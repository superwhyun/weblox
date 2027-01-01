import express, { type Request, type Router } from "express";
import type { SignInResponse } from "../../shared/accounts.ts";
import {
  BALANCE_PATH, cleanLoginId, isGoodPassword, LOGIN_PATH, LOGOUT_PATH, ME_PATH, PASSWORD_PATH, SIGN_UP_PATH, WALLET_CHALLENGE_PATH, WALLET_LOGIN_PATH,
  type BalanceResponse, type ChallengeResponse, type MeResponse,
} from "../../shared/login.ts";
import type { Balances } from "../rewards/Balances.ts";
import { cleanName } from "../names.ts";
import type { Account, AccountStore } from "./AccountStore.ts";
import { onError, refuse, tokenOf, visitorOf } from "./http.ts";
import { checkPassword, hashPassword } from "./Passwords.ts";
import { RateLimit } from "./RateLimit.ts";
import type { WalletLogin } from "./WalletLogin.ts";

const WINDOW_MS = 10 * 60_000;
const NO_CONTENT = 204;
const NOT_FOUND = 404;
const UNAVAILABLE = 503;
/** In ten minutes. Guesses are counted per visitor and per ID, so many visitors cannot share the work on one ID. */
const LIMITS = { challenges: 60, guessesPerVisitor: 30, guessesPerId: 20, signUps: 30 };

/** Signing up, and the two ways in: an ID with a password, and a wallet. */
export function loginApi(store: AccountStore, wallets: WalletLogin, balances: Pick<Balances, "of">, limits = LIMITS): Router {
  const router = express.Router();
  const json = express.json({ limit: "2kb" });
  const challenges = new RateLimit(limits.challenges, WINDOW_MS);
  const visitors = new RateLimit(limits.guessesPerVisitor, WINDOW_MS);
  const ids = new RateLimit(limits.guessesPerId, WINDOW_MS);
  const signUps = new RateLimit(limits.signUps, WINDOW_MS);
  const mayGuess = (req: Request, loginId: string): boolean => visitors.allow(visitorOf(req)) && ids.allow(loginId);

  router.get(ME_PATH, (req, res) => {
    const me = store.findByToken(tokenOf(req));
    res.set("Cache-Control", "no-store").json({
      loginId: me && store.passwords.idOf(me.id),
      name: me && me.name,
      address: me && store.walletOf(me.id),
      rewardsOn: store.rewardsOn,
      rewards: me ? store.rewards.recent(me.id) : [],
      openMicros: me ? store.rewards.openMicros(me.id) : 0,
    } satisfies MeResponse);
  });

  /** Apart from the rest, because the blockchain can be slow or away. */
  router.get(BALANCE_PATH, async (req, res) => {
    const me = store.findByToken(tokenOf(req));
    const wallet = me && store.walletOf(me.id);
    res.set("Cache-Control", "no-store");
    if (!wallet) { res.status(NOT_FOUND).json({ error: "no wallet" }); return; }
    try {
      res.json({ amount: await balances.of(wallet) } satisfies BalanceResponse);
    } catch (error) {
      console.error("[rewards] balance not read:", error instanceof Error ? error.message : error);
      res.status(UNAVAILABLE).json({ error: "balance not available" });
    }
  });

  router.post(LOGIN_PATH, json, async (req, res) => {
    const loginId = cleanLoginId(req.body?.id);
    const password: unknown = req.body?.password;
    if (!loginId || !isGoodPassword(password)) { refuse(res, "wrongPassword"); return; }
    if (!mayGuess(req, loginId)) { refuse(res, "tooMany"); return; }
    const found = store.passwords.find(loginId);
    if (!await checkPassword(password, found?.hash ?? null) || !found) { refuse(res, "wrongPassword"); return; }
    const { token, account } = store.open(found.accountId, tokenOf(req));
    res.json({ token, account: store.summarize(account) } satisfies SignInResponse);
  });

  router.post(SIGN_UP_PATH, json, async (req, res) => {
    const loginId = cleanLoginId(req.body?.id);
    const password: unknown = req.body?.password;
    if (!loginId) { refuse(res, "badId"); return; }
    if (!isGoodPassword(password)) { refuse(res, "badPassword"); return; }
    if (!signUps.allow(visitorOf(req))) { refuse(res, "tooMany"); return; }
    const made = store.signUp(loginId, await hashPassword(password), cleanName(req.body?.name || loginId));
    if (!made) { refuse(res, "idTaken"); return; }
    res.json({ token: made.token, account: store.summarize(made.account) } satisfies SignInResponse);
  });

  router.post(PASSWORD_PATH, json, async (req, res) => {
    const me = store.findByToken(tokenOf(req));
    const loginId = me && store.passwords.idOf(me.id);
    if (!me || !loginId) { refuse(res, "noAccount"); return; }
    const password: unknown = req.body?.password;
    if (!isGoodPassword(password)) { refuse(res, "badPassword"); return; }
    if (!mayGuess(req, loginId)) { refuse(res, "tooMany"); return; }
    if (!await isOwner(me, loginId, req.body)) { refuse(res, "wrongPassword"); return; }
    store.passwords.change(me.id, await hashPassword(password));
    // Whoever knew the old password may still be signed in somewhere.
    store.revokeOthers(me.id, tokenOf(req));
    res.sendStatus(NO_CONTENT);
  });

  /** The old password, or a fresh signature from the account's wallet for those who forgot it. */
  async function isOwner(me: Account, loginId: string, body: Record<string, unknown>): Promise<boolean> {
    if (body.signature !== undefined) { return await wallets.verify(body.nonce, body.signature) === (store.walletOf(me.id) ?? ""); }
    return isGoodPassword(body.current) && checkPassword(body.current, store.passwords.find(loginId)?.hash ?? null);
  }

  router.post(WALLET_CHALLENGE_PATH, json, (req, res) => {
    const origin = req.get("origin");
    if (!wallets.isTrusted(origin)) { refuse(res, "originNotAllowed"); return; }
    if (!challenges.allow(visitorOf(req))) { refuse(res, "tooMany"); return; }
    const challenge = wallets.challenge(req.body?.address, origin);
    if (!challenge) { refuse(res, "badAddress"); return; }
    res.json(challenge satisfies ChallengeResponse);
  });

  /** Opens the wallet's account, from any browser. A wallet seen for the first time joins the member who is signed in. */
  router.post(WALLET_LOGIN_PATH, json, async (req, res) => {
    const wallet = await wallets.verify(req.body?.nonce, req.body?.signature);
    if (!wallet) { refuse(res, "badSignature"); return; }
    const opened = store.openWallet(wallet, tokenOf(req));
    if (typeof opened === "string") { refuse(res, opened); return; }
    res.json({ token: opened.token, account: store.summarize(opened.account) } satisfies SignInResponse);
  });

  router.post(LOGOUT_PATH, (req, res) => {
    store.revoke(tokenOf(req));
    res.sendStatus(NO_CONTENT);
  });

  router.use(onError);
  return router;
}
