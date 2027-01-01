import { MetanomicError } from "@metanomic/game-sdk";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { coins, exactCoins, MICROS, REWARD_RULES } from "../src/shared/rewards.ts";
import { AccountStore } from "../src/server/accounts/AccountStore.ts";
import { chainId, rewardBank, walletOrigins } from "../src/server/rewards/config.ts";
import { startOfDay } from "../src/server/rewards/RewardLedger.ts";
import { RewardPayer, type Bank } from "../src/server/rewards/RewardPayer.ts";

const NOON = Date.UTC(2027, 0, 2, 3);
const DAY = 86_400_000;
let store: AccountStore;
let wallets = 0;
beforeEach(() => { store = new AccountStore(":memory:", true); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const rich = (to = store) => to.openWallet(`0x${String(++wallets).padStart(40, "0")}`, "", "W").account.id;
const poor = (to = store) => to.create("N").account.id;
const win = (winnerId: number, loserId: number, { score = 5, now = NOON, to = store } = {}) =>
  to.record({ winnerId, loserId, winnerScore: score, loserScore: 0, forfeit: score < 5 }, now).reward;
const PAID = { micros: REWARD_RULES.microsPerWin };

test("amounts are exact text", () => {
  expect([exactCoins(1), exactCoins(1_500_000), exactCoins(50 * MICROS)]).toEqual(["0.000001", "1.500000", "50.000000"]);
  expect(coins(1_500_000)).toBe("1.5");
});

test("a day starts at midnight in Korea", () => {
  expect(startOfDay(Date.UTC(2027, 0, 1, 14, 59))).toBe(Date.UTC(2026, 11, 31, 15));
  expect(startOfDay(Date.UTC(2027, 0, 1, 15))).toBe(Date.UTC(2027, 0, 1, 15));
});

describe("who earns a reward", () => {
  test("a winner with a wallet, for the same opponent once a day", () => {
    const [a, b] = [rich(), poor()];
    expect(win(a, b)).toEqual(PAID);
    expect(win(a, b)).toEqual({ reason: "sameOpponent" });
    expect(win(a, b, { now: NOON + DAY })).toEqual(PAID);
    expect(store.rewards.recent(a)).toHaveLength(2);
    expect(store.rewards.recent(b)).toEqual([]);
  });
  test("not without a wallet, and not for an opponent who left early", () => {
    expect(win(poor(), poor())).toEqual({ reason: "noWallet" });
    expect(win(rich(), poor(), { score: REWARD_RULES.minRoundsWon - 1 })).toEqual({ reason: "tooShort" });
    expect(win(rich(), poor(), { score: REWARD_RULES.minRoundsWon })).toEqual(PAID);
  });
  test("only so many times a day", () => {
    const a = rich();
    for (let i = 0; i < REWARD_RULES.winsPerDay; i++) { expect(win(a, poor())).toEqual(PAID); }
    expect(win(a, poor())).toEqual({ reason: "dailyLimit" });
  });
  test("the whole server has a limit too", () => {
    const wins = REWARD_RULES.microsPerDay / REWARD_RULES.microsPerWin;
    for (let i = 0; i < wins; i++) { expect(win(rich(), poor())).toEqual(PAID); }
    expect(win(rich(), poor())).toEqual({ reason: "serverLimit" });
    expect(win(rich(), poor(), { now: NOON + DAY })).toEqual(PAID);
  });
  test("nobody while rewards are switched off", () => {
    const off = new AccountStore(":memory:");
    expect(win(rich(off), poor(off), { to: off })).toBeUndefined();
    expect(off.rewards.open("pending")).toEqual([]);
  });
});

describe("RewardPayer", () => {
  const fakeBank = () => {
    const create = vi.fn<Bank["rewards"]["create"]>(async ({ rewardRef }) => ({ rewardId: "r", operationId: `op-${rewardRef}`, status: "QUEUED" }) as never);
    const get = vi.fn<Bank["operations"]["get"]>(async () => ({ status: "SUBMITTED" }) as never);
    return { create, get, bank: { rewards: { create }, operations: { get } } satisfies Bank };
  };
  const statusOf = (id: number) => store.rewards.recent(id).map((r) => r.status);

  test("sends once, and says paid only when the payment is final", async () => {
    const { create, get, bank } = fakeBank();
    const a = rich();
    win(a, poor());
    const payer = new RewardPayer(store.rewards, bank);
    await payer.tick();
    await payer.tick();
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0]![0]).toEqual({ recipient: store.walletOf(a), amount: "1.000000", rewardRef: expect.stringMatching(/^win:/) });
    expect(statusOf(a)).toEqual(["accepted"]);
    get.mockResolvedValue({ status: "FINALIZED" } as never);
    await payer.tick();
    expect(statusOf(a)).toEqual(["paid"]);
  });

  test("after a lost answer and a restart it sends exactly the same request", async () => {
    const dir = mkdtempSync(join(tmpdir(), "weblox-"));
    try {
      const path = join(dir, "db.sqlite");
      const before = new AccountStore(path, true);
      win(rich(before), poor(before), { to: before });
      const lost = fakeBank();
      lost.create.mockRejectedValue(new MetanomicError(0, "TIMEOUT", "no answer"));
      await new RewardPayer(before.rewards, lost.bank).tick();
      before.close();
      const after = new AccountStore(path, true);
      const { create, bank } = fakeBank();
      await new RewardPayer(after.rewards, bank).tick();
      expect(create.mock.calls).toEqual(lost.create.mock.calls);
      expect(after.rewards.open("accepted")).toHaveLength(1);
      after.close();
    } finally { rmSync(dir, { recursive: true }); }
  });

  test.each([[409, "BUDGET_EXCEEDED"], [401, "UNAUTHENTICATED"], [503, "HTTP_ERROR"]])("keeps the debt on %i %s", async (status, code) => {
    const { create, bank } = fakeBank();
    create.mockRejectedValueOnce(new MetanomicError(status, code, ""));
    const a = rich();
    win(a, poor());
    const payer = new RewardPayer(store.rewards, bank);
    await payer.tick();
    expect(statusOf(a)).toEqual(["pending"]);
    await payer.tick();
    expect(statusOf(a)).toEqual(["accepted"]);
  });

  test("a refused request fails alone", async () => {
    const { create, bank } = fakeBank();
    create.mockRejectedValueOnce(new MetanomicError(422, "VALIDATION", ""));
    const [a, b] = [rich(), rich()];
    win(a, poor());
    win(b, poor());
    await new RewardPayer(store.rewards, bank).tick();
    expect([statusOf(a), statusOf(b)]).toEqual([["failed"], ["accepted"]]);
  });

  test("a failed or unknown payment does not hold up the others", async () => {
    const { get, bank } = fakeBank();
    const [a, b, c] = [rich(), rich(), rich()];
    [a, b, c].forEach((id) => win(id, poor()));
    const payer = new RewardPayer(store.rewards, bank);
    await payer.tick();
    get.mockRejectedValueOnce(new MetanomicError(404, "NOT_FOUND", ""))
      .mockResolvedValueOnce({ status: "FAILED", error: "reverted" } as never)
      .mockResolvedValueOnce({ status: "FINALIZED" } as never);
    await payer.tick();
    expect([a, b, c].map(statusOf)).toEqual([["accepted"], ["failed"], ["paid"]]);
  });
});

test("settings come from the environment, and half of them is a mistake", () => {
  expect(rewardBank({})).toBeNull();
  expect(rewardBank({ METANOMIC_GAME_ID: "g", METANOMIC_GAME_KEY: "k" })?.gameId).toBe("g");
  expect(() => rewardBank({ METANOMIC_GAME_ID: "g" })).toThrow();
  expect(chainId({})).toBe(202601);
  expect(() => chainId({ METANOMIC_CHAIN_ID: "x" })).toThrow();
  expect(walletOrigins({ WEBLOX_ORIGIN: "https://a.example/, http://10.0.0.2:2567" })).toEqual(["https://a.example", "http://10.0.0.2:2567"]);
});
