import { describe, expect, test } from "vitest";
import { ROUND_SECONDS, ROUNDS_TO_WIN, TICK_RATE } from "../src/shared/constants.ts";
import { advanceMatch, forfeitTo, newMatch, startMatch, type Match, type Seats } from "../src/shared/match.ts";
import { InputBudget } from "../src/server/InputBudget.ts";
import { cleanName } from "../src/server/names.ts";

const ALIVE: Seats = [100, 100];
function until(m: Match, phase: Match["phase"], seats: Seats = ALIVE): Match {
  for (let i = 0; i < 20_000; i++) { if (m.phase === phase) { return m; } m = advanceMatch(m, seats); }
  throw new Error(`never reached ${phase}`);
}

describe("match flow", () => {
  test("waits until both seats are taken", () => {
    const waiting = newMatch();
    expect(advanceMatch(waiting, [100, null])).toBe(waiting);
    expect(advanceMatch(waiting, ALIVE)).toMatchObject({ phase: "countdown", round: 1 });
  });

  test("a kill scores a point and the next round follows", () => {
    const ended = advanceMatch(until(startMatch(), "live"), [0, 40]);
    expect(ended).toMatchObject({ phase: "roundEnd", winner: 1, scores: [0, 1] });
    expect(until(ended, "countdown")).toMatchObject({ round: 2, scores: [0, 1] });
  });

  test("a double kill scores for nobody", () => {
    expect(advanceMatch(until(startMatch(), "live"), [0, 0])).toMatchObject({ winner: -1, scores: [0, 0] });
  });

  test("on timeout the player with more HP wins", () => {
    let m = until(startMatch(), "live");
    for (let i = 0; i < ROUND_SECONDS * TICK_RATE - 1; i++) { m = advanceMatch(m, [80, 30]); }
    expect(m.phase).toBe("live");
    expect(advanceMatch(m, [80, 30])).toMatchObject({ phase: "roundEnd", winner: 0 });
  });

  test("the match ends at five round wins and then holds", () => {
    let m = startMatch();
    for (let i = 0; i < ROUNDS_TO_WIN; i++) { m = advanceMatch(until(m, "live"), [100, 0]); }
    m = until(m, "matchEnd");
    expect(m).toMatchObject({ winner: 0, scores: [5, 0], forfeit: false });
    expect(advanceMatch(m, ALIVE)).toBe(m);
  });

  test("a forfeit returns to waiting after a while", () => {
    expect(until(forfeitTo(startMatch(), 1), "waiting", [null, 100])).toEqual(newMatch());
  });
});

describe("input budget", () => {
  test("allows a short burst, then about one input per tick", () => {
    const budget = new InputBudget();
    const spend = () => { let n = 0; while (budget.trySpend()) { n++; } return n; };
    expect(spend()).toBe(15);
    let total = 0;
    for (let i = 0; i < 600; i++) { budget.refill(); total += spend(); }
    expect(total).toBeGreaterThanOrEqual(600);
    expect(total).toBeLessThan(620);
  });
});

describe("names", () => {
  test("trims, limits, and falls back", () => {
    expect(cleanName("  철수  ")).toBe("철수");
    expect(cleanName("가나다라마바사아자차카타파하")).toBe("가나다라마바사아자차카타");
    expect(cleanName("a\u0000\n b")).toBe("a b");
    expect(cleanName("   ")).toBe("플레이어");
    expect(cleanName({})).toBe("플레이어");
  });
});
