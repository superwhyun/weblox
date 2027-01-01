import express from "express";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { SignInResponse } from "../src/shared/accounts.ts";
import type { ChallengeResponse, WalletResponse } from "../src/shared/rewards.ts";
import { AccountStore } from "../src/server/accounts/AccountStore.ts";
import { walletApi } from "../src/server/accounts/walletApi.ts";
import { WalletLogin } from "../src/server/accounts/WalletLogin.ts";

const ORIGIN = "https://duel.example";
const CHAIN = 202601;
const newWallet = () => privateKeyToAccount(generatePrivateKey());

describe("WalletLogin", () => {
  const login = new WalletLogin(CHAIN, [ORIGIN]);
  const wallet = newWallet();

  test("accepts the right signature once", async () => {
    const { nonce, message } = login.challenge(wallet.address.toLowerCase(), ORIGIN)!;
    expect(message).toContain("duel.example wants you to sign in");
    expect(message).toContain(`Chain ID: ${CHAIN}`);
    const signature = await wallet.signMessage({ message });
    expect(await login.verify(nonce, signature)).toBe(wallet.address.toLowerCase());
    expect(await login.verify(nonce, signature)).toBeNull();
  });

  test("rejects another signer, another text, a late answer, and nonsense", async () => {
    const attempt = async (sign: (message: string) => Promise<unknown>, late = 0) => {
      const { nonce, message } = login.challenge(wallet.address, ORIGIN, 1000)!;
      return login.verify(nonce, await sign(message), 1000 + late);
    };
    expect(await attempt((message) => wallet.signMessage({ message }))).not.toBeNull();
    expect(await attempt((message) => newWallet().signMessage({ message }))).toBeNull();
    expect(await attempt((message) => wallet.signMessage({ message: `${message} ` }))).toBeNull();
    expect(await attempt((message) => wallet.signMessage({ message }), 5 * 60_000)).toBeNull();
    for (const junk of ["0x", "0x1234", "hello", 7, undefined]) { expect(await attempt(async () => junk)).toBeNull(); }
    expect(await login.verify("made-up", "0x12")).toBeNull();
    for (const bad of ["0x12", "", 5, undefined]) { expect(login.challenge(bad, ORIGIN)).toBeNull(); }
  });

  test("trusts only this computer and the configured address", () => {
    for (const ok of [ORIGIN, "http://localhost:5173", "http://127.0.0.1:2567"]) { expect(login.isTrusted(ok)).toBe(true); }
    for (const bad of ["https://evil.example", "https://localhost.evil.example", "http://duel.example", "null", "", undefined]) {
      expect(login.isTrusted(bad)).toBe(false);
    }
  });
});

describe("opening accounts with a wallet", () => {
  const [W1, W2] = [newWallet().address.toLowerCase(), newWallet().address.toLowerCase()] as const;
  let store: AccountStore;
  beforeEach(() => { store = new AccountStore(":memory:"); });

  test("a new wallet joins the nickname account and keeps its points", () => {
    const [me, foe] = [store.create("철수"), store.create("영희")];
    store.record({ winnerId: me.account.id, loserId: foe.account.id, winnerScore: 5, loserScore: 0, forfeit: false });
    const opened = store.openWallet(W1, me.token, "ignored");
    expect(opened).toMatchObject({ token: me.token, account: { id: me.account.id, name: "철수", rating: 1016 } });
    expect(store.walletOf(me.account.id)).toBe(W1);
  });

  test("the wallet opens the same account from another browser, without touching the one in use there", () => {
    const first = store.openWallet(W1, "", "철수");
    const other = store.create("영희");
    const again = store.openWallet(W1, other.token, "영희");
    expect(again.account).toMatchObject({ id: first.account.id, name: "철수" });
    expect(again.token).not.toBe(first.token);
    expect(store.findByToken(first.token)?.id).toBe(first.account.id);
    expect(store.findByToken(other.token)?.name).toBe("영희");
    expect(store.walletOf(other.account.id)).toBeNull();
  });

  test("a second wallet gets its own account", () => {
    const first = store.openWallet(W1, "", "철수");
    const second = store.openWallet(W2, first.token, "철수");
    expect(second.account.id).not.toBe(first.account.id);
    expect([store.walletOf(first.account.id), store.walletOf(second.account.id)]).toEqual([W1, W2]);
  });
});

test("a database from before wallets keeps its accounts", () => {
  const dir = mkdtempSync(join(tmpdir(), "weblox-"));
  try {
    const path = join(dir, "db.sqlite");
    const old = new AccountStore(path);
    const { token } = old.create("철수");
    old.close();
    const raw = new DatabaseSync(path);
    raw.exec("DROP TABLE rewards; DROP INDEX one_wallet_per_account; PRAGMA user_version = 1;");
    raw.close();
    const store = new AccountStore(path, true);
    expect(store.findByToken(token)?.name).toBe("철수");
    expect(store.openWallet("0xabc", token, "").account.name).toBe("철수");
    expect(store.rewards.open("pending")).toEqual([]);
    store.close();
  } finally { rmSync(dir, { recursive: true }); }
});

describe("wallet API", () => {
  let store: AccountStore;
  let base: string;
  let close: () => void;
  const listen = (limit?: number) => {
    store = new AccountStore(":memory:", true);
    const server = express().use(walletApi(store, new WalletLogin(CHAIN, [ORIGIN]), limit)).listen(0);
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
    close = () => server.close();
  };
  beforeEach(() => listen());
  afterEach(() => close());
  const post = (path: string, body: object, { token = "", origin = ORIGIN } = {}) => fetch(`${base}/api/wallet/${path}`, {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", Origin: origin, Authorization: `Bearer ${token}` },
  });
  const look = async (token: string) =>
    await (await fetch(`${base}/api/wallet`, { headers: { Authorization: `Bearer ${token}` } })).json() as WalletResponse;

  test("signs in, shows the wallet, and signs out", async () => {
    const wallet = newWallet();
    const { nonce, message } = await (await post("challenge", { address: wallet.address })).json() as ChallengeResponse;
    const answer = await post("login", { nonce, signature: await wallet.signMessage({ message }), name: "철수" });
    const { token, account } = await answer.json() as SignInResponse;
    expect(account).toMatchObject({ name: "철수", rating: 1000 });
    expect(await look(token)).toEqual({ rewardsOn: true, address: wallet.address.toLowerCase(), rewards: [] });
    expect((await post("logout", {}, { token })).status).toBe(204);
    expect((await look(token)).address).toBeNull();
  });

  test("refuses other pages, bad addresses, and wrong signatures", async () => {
    const { address } = newWallet();
    expect((await post("challenge", { address }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("challenge", { address: "0x1" })).status).toBe(400);
    const { nonce, message } = await (await post("challenge", { address })).json() as ChallengeResponse;
    expect((await post("login", { nonce, signature: await newWallet().signMessage({ message }) })).status).toBe(401);
  });

  test("a nickname account cannot be signed out, because nothing could open it again", async () => {
    const { token } = store.create("철수");
    expect((await post("logout", {}, { token })).status).toBe(409);
    expect(store.findByToken(token)).not.toBeNull();
  });

  test("limits how often one address asks", async () => {
    close();
    listen(1);
    const { address } = newWallet();
    expect((await post("challenge", { address })).status).toBe(200);
    expect((await post("challenge", { address })).status).toBe(429);
  });
});
