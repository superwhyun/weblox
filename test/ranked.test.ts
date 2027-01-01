import { ColyseusTestServer } from "@colyseus/testing";
import type { Room as SdkRoom } from "@colyseus/sdk";
import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { RankingResponse, SignInResponse } from "../src/shared/accounts.ts";
import { AccountStore } from "../src/server/accounts/AccountStore.ts";
import { accountApi } from "../src/server/accounts/api.ts";
import { accounts } from "../src/server/accounts/store.ts";
import appConfig from "../src/server/app.config.ts";
import type { DuelRoom } from "../src/server/DuelRoom.ts";
import { ROOM_NAME } from "../src/shared/constants.ts";

const PORT = 2598;
const BASE = `http://localhost:${PORT}`;
let colyseus: ColyseusTestServer<any>;
beforeAll(async () => {
  // `boot` always uses one fixed port, which DuelRoom.test.ts already takes when files run side by side.
  await appConfig.listen(PORT);
  colyseus = new ColyseusTestServer(appConfig as any);
});
afterAll(async () => { await colyseus.shutdown(); });
beforeEach(async () => { await colyseus.cleanup(); });

async function until(what: string, check: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) { throw new Error(`timed out: ${what}`); } await new Promise((r) => setTimeout(r, 10)); }
}
const post = (base: string, body: string, token?: string) => fetch(`${base}/api/account`, {
  method: "POST", body, headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
});
const signIn = async (name: string, token?: string): Promise<SignInResponse> =>
  (await post(BASE, JSON.stringify({ name }), token)).json() as Promise<SignInResponse>;
const recordOf = (token: string) => { const { rating, wins, losses } = accounts.findByToken(token)!; return [rating, wins, losses]; };

async function duel(tokenA?: string, tokenB?: string) {
  const room = (await colyseus.createRoom(ROOM_NAME, {})) as unknown as DuelRoom;
  const told: any[][] = [[], []];
  const clients: SdkRoom<any, any>[] = [];
  for (const [i, token] of [tokenA, tokenB].entries()) {
    const c = await colyseus.connectTo(room as any, { name: `guest${i}`, token });
    c.reconnection.enabled = false;
    c.onMessage("rating", (m: any) => told[i]!.push(m));
    clients.push(c);
  }
  await until("countdown", () => room.state.phase === "countdown");
  const set = (over: object) => { (room as any).match = { ...(room as any).match, ...over }; };
  const goLive = async () => { set({ ticksLeft: 1 }); await until("live", () => room.state.phase === "live"); };
  return { room, clients, told, set, goLive };
}
/** Player A wins the last round at 4 to 2. */
async function finish(d: Awaited<ReturnType<typeof duel>>) {
  d.set({ scores: [4, 2] });
  await d.goLive();
  d.room.state.players.get(d.clients[1]!.sessionId)!.hp = 0;
  await until("result", () => d.told.every((t) => t.length > 0));
}

describe("account API", () => {
  test("makes an account, recognises it, and renames it", async () => {
    const made = await signIn("  철수  ");
    expect(made.account).toMatchObject({ name: "철수", rating: 1000, rank: null });
    const again = await signIn("영희", made.token);
    expect(again.token).toBe(made.token);
    expect(again.account).toMatchObject({ name: "영희", tag: made.account.tag });
  });
  test("an unknown key gets a new account", async () => {
    expect((await signIn("철수", "made-up")).token).not.toBe("made-up");
  });
  test("broken requests get a 400", async () => { expect((await post(BASE, "{nope")).status).toBe(400); });
  test("limits how many accounts one address makes", async () => {
    const server = express().use(accountApi(new AccountStore(":memory:"), 1)).listen(0);
    try {
      const base = `http://localhost:${(server.address() as AddressInfo).port}`;
      const first = await post(base, "{}");
      const { token } = await first.json() as SignInResponse;
      expect((await post(base, "{}")).status).toBe(429);
      expect((await post(base, "{}", token)).status).toBe(200);
    } finally { server.close(); }
  });
});

describe("ranked matches", () => {
  test("a finished match moves points once and shows up in the ranking", async () => {
    const [a, b] = [await signIn("이긴이"), await signIn("진이")];
    const d = await duel(a.token, b.token);
    expect([...d.room.state.players.values()].map((p) => p.name)).toEqual(["이긴이", "진이"]);
    await finish(d);
    expect(d.told).toEqual([[{ ranked: true, rating: 1016, delta: 16 }], [{ ranked: true, rating: 984, delta: -16 }]]);
    // The winner leaving after the last round must not turn the result around.
    await d.clients[0]!.leave();
    await until("seat freed", () => d.room.state.players.size === 1);
    expect([recordOf(a.token), recordOf(b.token)]).toEqual([[1016, 1, 0], [984, 0, 1]]);
    const ranking = await (await fetch(`${BASE}/api/ranking`, { headers: { Authorization: `Bearer ${b.token}` } })).json() as RankingResponse;
    expect(ranking.top.find((r) => r.isMe)).toMatchObject({ name: "진이", rating: 984 });
    expect(JSON.stringify(ranking)).not.toContain(b.token);
  });

  test("a rematch counts as another match", async () => {
    const [a, b] = [await signIn("A"), await signIn("B")];
    const d = await duel(a.token, b.token);
    await finish(d);
    d.set({ ticksLeft: 1 });
    await until("match end", () => d.room.state.phase === "matchEnd");
    d.clients.forEach((c) => c.send("rematch"));
    await until("countdown", () => d.room.state.phase === "countdown");
    d.told.forEach((t) => t.splice(0));
    await finish(d);
    expect(recordOf(a.token).slice(1)).toEqual([2, 0]);
  });

  test("leaving a fight is a loss", async () => {
    const [a, b] = [await signIn("A"), await signIn("B")];
    const d = await duel(a.token, b.token);
    await d.goLive();
    await d.clients[0]!.leave();
    await until("result", () => d.told[1]!.length > 0);
    expect([recordOf(a.token), recordOf(b.token)]).toEqual([[984, 0, 1], [1016, 1, 0]]);
  });

  test("leaving before the first round, or the server closing the room, costs nothing", async () => {
    const [a, b] = [await signIn("A"), await signIn("B")];
    const early = await duel(a.token, b.token);
    await early.clients[0]!.leave();
    await until("seat freed", () => early.room.state.players.size === 1);
    const closed = await duel(a.token, b.token);
    await closed.goLive();
    await closed.room.disconnect();
    expect([recordOf(a.token), recordOf(b.token)]).toEqual([[1000, 0, 0], [1000, 0, 0]]);
  });

  test("nobody gains points when both connections are lost", async () => {
    const [a, b] = [await signIn("A"), await signIn("B")];
    const d = await duel(a.token, b.token);
    await d.goLive();
    d.room.state.players.get(d.clients[1]!.sessionId)!.connected = false;
    await d.clients[0]!.leave();
    await until("seat freed", () => d.room.state.players.size === 1);
    expect(recordOf(b.token)).toEqual([1000, 0, 0]);
  });

  test("one account in both seats is not ranked", async () => {
    const a = await signIn("A");
    const d = await duel(a.token, a.token);
    await finish(d);
    expect(d.told[0]).toEqual([{ ranked: false, reason: "sameAccount" }]);
    expect(recordOf(a.token)).toEqual([1000, 0, 0]);
  });

  test("games against the computer are not ranked", async () => {
    const a = await signIn("A");
    const room = (await colyseus.createRoom(ROOM_NAME, { bot: "easy" })) as unknown as DuelRoom;
    const c = await colyseus.connectTo(room as any, { token: a.token });
    c.reconnection.enabled = false;
    c.send("pause", false);
    await until("countdown", () => room.state.phase === "countdown");
    (room as any).match = { ...(room as any).match, scores: [4, 4], ticksLeft: 1 };
    await until("live", () => room.state.phase === "live");
    room.state.players.get("bot")!.hp = 0;
    await until("round end", () => room.state.phase === "roundEnd");
    await c.leave();
    expect(recordOf(a.token)).toEqual([1000, 0, 0]);
  });
});
