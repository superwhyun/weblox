import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { AccountStore } from "../src/server/accounts/AccountStore.ts";
import { eloGain, START_RATING } from "../src/server/accounts/elo.ts";
import { RankedSeats } from "../src/server/accounts/RankedSeats.ts";
import { RateLimit } from "../src/server/accounts/RateLimit.ts";

let store: AccountStore;
beforeEach(() => { store = new AccountStore(":memory:"); });
let members = 0;
const signUp = (to: AccountStore, name: string) => to.signUp(`id${++members}`, "hash", name)!;
const add = (name: string) => signUp(store, name).account;
const beat = (winnerId: number, loserId: number) =>
  store.record({ winnerId, loserId, winnerScore: 5, loserScore: 2, forfeit: false });

describe("eloGain", () => {
  test("pays 16 points between equals, more for an upset, less for a favourite", () => {
    expect(eloGain(1000, 1000)).toBe(16);
    expect(eloGain(1000, 1400)).toBe(29);
    expect(eloGain(1400, 1000)).toBe(3);
  });
  test("a win always pays something", () => { expect(eloGain(4000, 0)).toBe(1); });
});

describe("AccountStore", () => {
  test("only the right key opens an account", () => {
    const { token, account } = signUp(store, "철수");
    expect(store.findByToken(token)).toMatchObject({ id: account.id, name: "철수", rating: START_RATING });
    for (const bad of ["", "nope", undefined, 5, { token }]) { expect(store.findByToken(bad)).toBeNull(); }
  });

  test("a result moves the same number of points from loser to winner", () => {
    const [a, b] = [add("A"), add("B")];
    const { points, winner, loser } = beat(a.id, b.id);
    expect(points).toBe(16);
    expect(winner).toMatchObject({ rating: 1016, wins: 1, losses: 0 });
    expect(loser).toMatchObject({ rating: 984, wins: 0, losses: 1 });
  });

  test("a failed save changes nothing", () => {
    const a = add("A");
    expect(() => beat(a.id, 999)).toThrow();
    expect(() => beat(a.id, a.id)).toThrow();
    expect(store.top(10, null)).toEqual([]);
    expect(store.rename(a.id, "A")).toMatchObject({ rating: START_RATING, wins: 0 });
  });

  test("the ranking leaves out people without matches and marks me", () => {
    const [a, b, c, d] = [add("A"), add("B"), add("C"), add("D")];
    beat(a.id, b.id);
    beat(c.id, b.id);
    beat(c.id, a.id);
    expect(store.top(10, a.id).map((r) => [r.rank, r.name, r.isMe])).toEqual([[1, "C", false], [2, "A", true], [3, "B", false]]);
    expect(store.top(1, null)).toHaveLength(1);
    expect(store.top(10, null)[0]).not.toHaveProperty("id");
    expect(store.summarize(d).rank).toBeNull();
    expect(store.summarize(store.rename(b.id, "B2"))).toMatchObject({ rank: 3, name: "B2" });
  });

  test("equal ratings share a rank in the list and in the summary", () => {
    const [a, b, c, d] = [add("A"), add("B"), add("C"), add("D")];
    beat(a.id, b.id);
    beat(c.id, d.id);
    expect(store.top(10, null).map((r) => r.rank)).toEqual([1, 1, 3, 3]);
    expect(store.summarize(store.rename(d.id, "D")).rank).toBe(3);
  });

  test("data survives a restart, and the file holds no usable key", () => {
    const dir = mkdtempSync(join(tmpdir(), "weblox-"));
    try {
      const path = join(dir, "nested", "db.sqlite");
      const first = new AccountStore(path);
      const { token } = signUp(first, "철수");
      first.close();
      const second = new AccountStore(path);
      expect(second.findByToken(token)?.name).toBe("철수");
      second.close();
      expect(readFileSync(path).includes(token)).toBe(false);
    } finally { rmSync(dir, { recursive: true }); }
  });
});

describe("RankedSeats", () => {
  const settle = (a: ReturnType<typeof add> | null, b: ReturnType<typeof add> | null) => {
    const seats = new RankedSeats(store);
    seats.join("sa", 0, a);
    seats.join("sb", 1, b);
    return seats.settle({ winner: 1, scores: [3, 5], forfeit: false });
  };
  test("tells each player their own change", () => {
    const told = settle(add("A"), add("B"));
    expect(told.get("sa")).toEqual({ ranked: true, rating: 984, delta: -16 });
    expect(told.get("sb")).toEqual({ ranked: true, rating: 1016, delta: 16 });
  });
  test("does not rank guests or one account against itself", () => {
    const a = add("A");
    expect(settle(a, null).get("sa")).toEqual({ ranked: false, reason: "guest" });
    expect(settle(a, a).get("sa")).toEqual({ ranked: false, reason: "sameAccount" });
    expect(store.top(10, null)).toEqual([]);
  });
  test("says so when saving fails", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = add("A");
    expect(settle(a, { ...a, id: 999 }).get("sb")).toEqual({ ranked: false, reason: "error" });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
  test("a player alone has nothing to settle", () => {
    const seats = new RankedSeats(store);
    seats.join("sa", 0, add("A"));
    expect(seats.settle({ winner: 0, scores: [5, 0], forfeit: false }).size).toBe(0);
  });
});

test("RateLimit counts per key and starts over in the next window", () => {
  const limit = new RateLimit(2, 1000);
  expect([limit.allow("a", 0), limit.allow("a", 1), limit.allow("a", 2)]).toEqual([true, true, false]);
  expect(limit.allow("b", 2)).toBe(true);
  expect(limit.allow("a", 1000)).toBe(true);
});
