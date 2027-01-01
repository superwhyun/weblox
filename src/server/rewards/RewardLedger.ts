import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { REWARD_RULES, type RewardNote, type RewardRow, type RewardStatus } from "../../shared/rewards.ts";

export const REWARD_SCHEMA = `
  CREATE TABLE rewards (
    ref TEXT PRIMARY KEY,
    match_id INTEGER NOT NULL UNIQUE REFERENCES matches (id),
    account_id INTEGER NOT NULL REFERENCES accounts (id),
    opponent_id INTEGER NOT NULL REFERENCES accounts (id),
    wallet TEXT NOT NULL,
    micros INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    operation_id TEXT,
    error TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX rewards_by_account ON rewards (account_id, created_at);
  CREATE INDEX rewards_by_time ON rewards (created_at);
  CREATE INDEX rewards_open ON rewards (status) WHERE status IN ('pending', 'accepted');
`;
/** Wins against the computer have no match record and no opponent, so both columns may now be empty. */
export const BOT_REWARD_SCHEMA = `
  CREATE TABLE new_rewards (
    ref TEXT PRIMARY KEY,
    match_id INTEGER UNIQUE REFERENCES matches (id),
    account_id INTEGER NOT NULL REFERENCES accounts (id),
    opponent_id INTEGER REFERENCES accounts (id),
    wallet TEXT NOT NULL,
    micros INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    operation_id TEXT,
    error TEXT,
    created_at INTEGER NOT NULL,
    CHECK ((match_id IS NULL) = (opponent_id IS NULL))
  ) STRICT;
  INSERT INTO new_rewards (ref, match_id, account_id, opponent_id, wallet, micros, status, operation_id, error, created_at)
    SELECT ref, match_id, account_id, opponent_id, wallet, micros, status, operation_id, error, created_at FROM rewards ORDER BY rowid;
  DROP TABLE rewards;
  ALTER TABLE new_rewards RENAME TO rewards;
  CREATE INDEX rewards_by_account ON rewards (account_id, created_at);
  CREATE INDEX rewards_by_time ON rewards (created_at);
  CREATE INDEX rewards_open ON rewards (status) WHERE status IN ('pending', 'accepted');
`;
const DAY_MS = 86_400_000;
/** The daily limits start over at midnight in Korea, which has no summer time. */
const KOREA_OFFSET_MS = 9 * 3_600_000;
const SHOWN = 3;

/** `match` is null for a win against the computer. */
export interface Win { winnerId: number; wallet: string | null; match: { id: number; loserId: number; winnerScore: number } | null; }
/** What is sent to the reward server. It never changes, so that sending it again cannot pay twice. */
export interface OpenReward { ref: string; wallet: string; micros: number; operationId: string | null; }

export const startOfDay = (now: number): number => Math.floor((now + KOREA_OFFSET_MS) / DAY_MS) * DAY_MS - KOREA_OFFSET_MS;

/** Every coin the game owes. A reward is written here before anyone is asked to pay it. */
export class RewardLedger {
  constructor(private readonly db: DatabaseSync) {}

  /** Call inside a transaction, the one that saves the match if there is one. */
  grant({ winnerId, wallet, match }: Win, now: number): RewardNote {
    if (match && match.winnerScore < REWARD_RULES.minRoundsWon) { return { reason: "tooShort" }; }
    if (wallet === null) { return { reason: "noWallet" }; }
    const since = startOfDay(now);
    const mine = this.db.prepare(`
      SELECT COUNT(*) AS wins, COALESCE(SUM(opponent_id IS ?), 0) AS same FROM rewards WHERE account_id = ? AND created_at >= ?`)
      .get(match?.loserId ?? null, winnerId, since) as { wins: number; same: number };
    if (mine.wins >= REWARD_RULES.winsPerDay) { return { reason: "dailyLimit" }; }
    if (match && mine.same >= REWARD_RULES.winsPerOpponentPerDay) { return { reason: "sameOpponent" }; }
    const { spent } = this.db.prepare("SELECT COALESCE(SUM(micros), 0) AS spent FROM rewards WHERE created_at >= ?")
      .get(since) as { spent: number };
    const micros = REWARD_RULES.microsPerWin;
    if (spent + micros > REWARD_RULES.microsPerDay) { return { reason: "serverLimit" }; }
    // Random, because match numbers start over when the database is replaced.
    this.db.prepare(`
      INSERT INTO rewards (ref, match_id, account_id, opponent_id, wallet, micros, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(`win:${randomUUID()}`, match?.id ?? null, winnerId, match?.loserId ?? null, wallet, micros, now);
    return { micros };
  }

  open(status: "pending" | "accepted"): OpenReward[] {
    return this.db.prepare(`
      SELECT ref, wallet, micros, operation_id AS operationId FROM rewards WHERE status = ? ORDER BY created_at, rowid`)
      .all(status) as unknown as OpenReward[];
  }

  accept(ref: string, operationId: string): void {
    this.db.prepare("UPDATE rewards SET status = 'accepted', operation_id = ? WHERE ref = ? AND status = 'pending'").run(operationId, ref);
  }

  close(ref: string, status: Extract<RewardStatus, "paid" | "failed">, error: string | null = null): void {
    this.db.prepare("UPDATE rewards SET status = ?, error = ? WHERE ref = ? AND status IN ('pending', 'accepted')").run(status, error, ref);
  }

  /** Coins on their way to an account. */
  openMicros(accountId: number): number {
    const { micros } = this.db.prepare(`
      SELECT COALESCE(SUM(micros), 0) AS micros FROM rewards WHERE account_id = ? AND status IN ('pending', 'accepted')`)
      .get(accountId) as { micros: number };
    return micros;
  }

  recent(accountId: number): RewardRow[] {
    return (this.db.prepare(`
      SELECT micros, status, created_at AS at FROM rewards WHERE account_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`)
      .all(accountId, SHOWN) as unknown as RewardRow[]).map((row) => ({ ...row }));
  }
}
