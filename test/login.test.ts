import express from "express";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { SignInResponse } from "../src/shared/accounts.ts";
import { cleanLoginId, type ChallengeResponse, type MeResponse } from "../src/shared/login.ts";
import { AccountStore } from "../src/server/accounts/AccountStore.ts";
import { loginApi } from "../src/server/accounts/loginApi.ts";
import { WalletLogin } from "../src/server/accounts/WalletLogin.ts";

const ORIGIN = "https://duel.example";
const CHAIN = 202601;
let members = 0;
const signUp = (to: AccountStore, name: string) => to.signUp(`id${++members}`, "hash", name)!;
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

  const create = (name: string) => signUp(store, name);
  const open = (wallet: string, token: string) => {
    const opened = store.openWallet(wallet, token);
    if (typeof opened === "string") { throw new Error(opened); }
    return opened;
  };

  test("a new wallet joins the account in use and keeps its points", () => {
    const [me, foe] = [create("철수"), create("영희")];
    store.record({ winnerId: me.account.id, loserId: foe.account.id, winnerScore: 5, loserScore: 0, forfeit: false });
    expect(open(W1, me.token)).toMatchObject({ token: me.token, account: { id: me.account.id, name: "철수", rating: 1016 } });
    expect(store.walletOf(me.account.id)).toBe(W1);
  });

  test("afterwards the wallet alone opens that account, without touching another one in use", () => {
    const first = create("철수");
    open(W1, first.token);
    expect(open(W1, "").account.id).toBe(first.account.id);
    const other = create("영희");
    const again = open(W1, other.token);
    expect(again.account).toMatchObject({ id: first.account.id, name: "철수" });
    expect(again.token).not.toBe(first.token);
    expect(store.findByToken(first.token)?.id).toBe(first.account.id);
    expect(store.findByToken(other.token)?.name).toBe("영희");
    expect(store.walletOf(other.account.id)).toBeNull();
  });

  test("a wallet never makes an account, and an account takes only one wallet", () => {
    expect(store.openWallet(W1, "")).toBe("noAccount");
    expect(store.openWallet(W1, "made-up")).toBe("noAccount");
    const { token, account } = create("철수");
    open(W1, token);
    expect(store.openWallet(W2, token)).toBe("otherWallet");
    expect(store.walletOf(account.id)).toBe(W1);
  });
});

test("old nickname accounts stay in the file, but nobody is signed in to them or ranked", () => {
  const dir = mkdtempSync(join(tmpdir(), "weblox-"));
  try {
    const path = join(dir, "db.sqlite");
    const old = new AccountStore(path);
    const [a, b] = [signUp(old, "철수"), signUp(old, "영희")];
    old.openWallet("0xabc", a.token);
    old.record({ winnerId: a.account.id, loserId: b.account.id, winnerScore: 5, loserScore: 0, forfeit: false });
    old.close();
    const raw = new DatabaseSync(path);
    raw.exec("DROP TABLE passwords; PRAGMA user_version = 3;");
    raw.close();
    const store = new AccountStore(path);
    expect([store.findByToken(a.token), store.top(10, null)]).toEqual([null, []]);
    const fresh = signUp(store, "새 회원");
    expect(store.openWallet("0xabc", fresh.token)).toMatchObject({ account: { name: "새 회원", rating: 1000 } });
    store.record({ winnerId: fresh.account.id, loserId: signUp(store, "B").account.id, winnerScore: 5, loserScore: 0, forfeit: false });
    expect(store.top(10, null).map((r) => [r.rank, r.name])).toEqual([[1, "새 회원"], [2, "B"]]);
    store.close();
    const again = new DatabaseSync(path);
    expect(again.prepare("SELECT COUNT(*) AS n FROM matches").get()).toEqual({ n: 2 });
    again.close();
  } finally { rmSync(dir, { recursive: true }); }
});

test("a database from before wallets can be opened", () => {
  const dir = mkdtempSync(join(tmpdir(), "weblox-"));
  try {
    const path = join(dir, "db.sqlite");
    new AccountStore(path).close();
    const raw = new DatabaseSync(path);
    raw.exec("DROP TABLE rewards; DROP TABLE passwords; DROP INDEX one_wallet_per_account; PRAGMA user_version = 1;");
    raw.close();
    const store = new AccountStore(path, true);
    expect(signUp(store, "철수").account.name).toBe("철수");
    expect(store.rewards.open("pending")).toEqual([]);
    store.close();
  } finally { rmSync(dir, { recursive: true }); }
});

test("IDs are compared without case, and only simple ones are allowed", () => {
  expect([" ChulSoo_1 ", "철수"].map(cleanLoginId)).toEqual(["chulsoo_1", "철수"]);
  for (const bad of ["a", "a b", "a".repeat(21), "<b>", "ㄱㄴ", 5, undefined]) { expect(cleanLoginId(bad)).toBeNull(); }
});

describe("login API", () => {
  const [SECRET, CHANGED, FROM_WALLET, WRONG] = Array.from({ length: 4 }, () => crypto.randomUUID()) as [string, string, string, string];
  const LIMITS = { challenges: 100, guessesPerVisitor: 100, guessesPerId: 100, signUps: 100 };
  let balanceOf: (wallet: string) => Promise<string>;
  let store: AccountStore;
  let base: string;
  let close: () => void;
  const listen = (limits = LIMITS) => {
    store = new AccountStore(":memory:", true);
    const server = express().use(loginApi(store, new WalletLogin(CHAIN, [ORIGIN]), { of: (wallet) => balanceOf(wallet) }, limits)).listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
    close = () => server.close();
  };
  beforeEach(() => listen());
  afterEach(() => close());
  const post = (path: string, body: object, { token = "", origin = ORIGIN, visitor = "" } = {}) => fetch(`${base}/${path}`, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Origin: origin, Authorization: `Bearer ${token}`, ...(visitor && { "CF-Connecting-IP": visitor }) },
  });
  const look = async (token: string) => await (await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${token}` } })).json() as MeResponse;
  const problem = async (answer: Promise<Response>) => { const r = await answer; return [r.status, (await r.json()).error]; };
  const wallet = newWallet();
  const prove = async (signer = wallet) => {
    const { nonce, message } = await (await post("wallet/challenge", { address: signer.address })).json() as ChallengeResponse;
    return { nonce, signature: await signer.signMessage({ message }) };
  };
  const withPassword = async (id = "ChulSoo") => {
    const answer = await post("signup", { id, password: SECRET, name: "철수" });
    expect(answer.status).toBe(200);
    const { token } = await answer.json() as SignInResponse;
    return { token, account: store.findByToken(token)! };
  };

  test("an account with a wallet opens with the password and with the wallet", async () => {
    const { token, account } = await withPassword();
    expect((await post("wallet/login", await prove(), { token })).status).toBe(200);
    expect(await look(token)).toEqual({ loginId: "chulsoo", name: "철수", openMicros: 0, address: wallet.address.toLowerCase(), rewardsOn: true, rewards: [] });
    expect((await post("logout", {}, { token })).status).toBe(204);
    expect((await look(token)).loginId).toBeNull();
    for (const answer of [await post("login", { id: "CHULSOO", password: SECRET }), await post("wallet/login", await prove())]) {
      const back = await answer.json() as SignInResponse;
      expect(back.account.tag).toBe(account.tag);
      expect(store.findByToken(back.token)?.id).toBe(account.id);
    }
  });

  test("shows what the wallet holds to its owner, and says so when it cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    balanceOf = async (asked) => (asked === wallet.address.toLowerCase() ? "12.5" : "0");
    const ask = (token = "") => fetch(`${base}/balance`, { headers: { Authorization: `Bearer ${token}` } });
    const { token } = await withPassword();
    expect([(await ask()).status, (await ask(token)).status]).toEqual([404, 404]);
    await post("wallet/login", await prove(), { token });
    const byPassword = await (await post("login", { id: "chulsoo", password: SECRET })).json() as SignInResponse;
    expect(await (await ask(byPassword.token)).json()).toEqual({ amount: "12.5" });
    balanceOf = () => Promise.reject(new Error("away"));
    const failed = await ask(token);
    expect([failed.status, await failed.json()]).toEqual([503, { error: "balance not available" }]);
    vi.restoreAllMocks();
  });

  test("a wallet cannot sign in or join before someone has signed up", async () => {
    expect(await problem(post("wallet/login", await prove()))).toEqual([404, "noAccount"]);
  });

  test("wrong passwords and unknown IDs get the same answer", async () => {
    await withPassword();
    for (const body of [{ id: "chulsoo", password: WRONG }, { id: "nobody", password: SECRET }, { id: 5 }, { id: "chulsoo", password: "x".repeat(200) }]) {
      expect(await problem(post("login", body))).toEqual([401, "wrongPassword"]);
    }
  });

  test("an ID belongs to one account, and weak passwords are refused", async () => {
    await withPassword();
    expect(await problem(post("signup", { id: "chulsoo", password: SECRET }))).toEqual([409, "idTaken"]);
    expect(await problem(post("signup", { id: "x", password: SECRET }))).toEqual([400, "badId"]);
    expect(await problem(post("signup", { id: "younghee", password: "short" }))).toEqual([400, "badPassword"]);
    expect(await problem(post("password", { password: SECRET }))).toEqual([404, "noAccount"]);
  });

  test("changing the password needs the old one or the wallet, and signs out everyone else", async () => {
    const { token } = await withPassword();
    await post("wallet/login", await prove(), { token });
    const elsewhere = await (await post("login", { id: "chulsoo", password: SECRET })).json() as SignInResponse;
    expect(await problem(post("password", { password: CHANGED }, { token }))).toEqual([401, "wrongPassword"]);
    expect(await problem(post("password", { password: CHANGED, current: WRONG }, { token }))).toEqual([401, "wrongPassword"]);
    expect(await problem(post("password", { password: CHANGED, ...await prove(newWallet()) }, { token }))).toEqual([401, "wrongPassword"]);
    expect(store.findByToken(elsewhere.token)).not.toBeNull();
    expect((await post("password", { password: CHANGED, current: SECRET }, { token })).status).toBe(204);
    expect([store.findByToken(elsewhere.token), store.findByToken(token)?.name]).toEqual([null, "철수"]);
    expect((await post("login", { id: "chulsoo", password: SECRET })).status).toBe(401);
    expect((await post("password", { password: FROM_WALLET, ...await prove() }, { token })).status).toBe(204);
    expect((await post("login", { id: "chulsoo", password: FROM_WALLET })).status).toBe(200);
  });

  test("the password itself is not stored", async () => {
    await withPassword();
    const hash = store.passwords.find("chulsoo")!.hash;
    expect(hash).not.toContain(SECRET);
    expect(Buffer.from(hash, "base64").toString()).not.toContain(SECRET);
  });

  test("guesses are limited per visitor behind the tunnel, and per ID for many visitors", async () => {
    close();
    listen({ challenges: 1, guessesPerVisitor: 2, guessesPerId: 3, signUps: 1 });
    const guess = async (visitor: string, id: string) => (await post("login", { id, password: WRONG }, { visitor })).status;
    expect([await guess("1.1.1.1", "aa"), await guess("1.1.1.1", "bb"), await guess("1.1.1.1", "cc")]).toEqual([401, 401, 429]);
    expect([await guess("2.2.2.2", "aa"), await guess("3.3.3.3", "aa"), await guess("4.4.4.4", "aa")]).toEqual([401, 401, 429]);
    expect((await post("wallet/challenge", { address: wallet.address })).status).toBe(200);
    expect((await post("wallet/challenge", { address: wallet.address })).status).toBe(429);
    expect((await post("signup", { id: "one", password: SECRET })).status).toBe(200);
    expect((await post("signup", { id: "two", password: SECRET })).status).toBe(429);
  });

  test("refuses other pages, bad addresses, and wrong signatures", async () => {
    const { address } = wallet;
    expect((await post("wallet/challenge", { address }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("wallet/challenge", { address: "0x1" })).status).toBe(400);
    const { nonce, message } = await (await post("wallet/challenge", { address })).json() as ChallengeResponse;
    expect((await post("wallet/login", { nonce, signature: await newWallet().signMessage({ message }) })).status).toBe(401);
  });
});
