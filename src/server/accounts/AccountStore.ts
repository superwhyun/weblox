import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AccountSummary, RankRow } from "../../shared/accounts.ts";
import { eloGain, START_RATING } from "./elo.ts";

export interface Account {
  id: number;
  tag: string;
  name: string;
  rating: number;
  wins: number;
  losses: number;
}

export interface RankedResult {
  winnerId: number;
  loserId: number;
  winnerScore: number;
  loserScore: number;
  forfeit: boolean;
}

/** A key stored in the browser. Another way to sign in, such as Google, becomes another provider. */
const DEVICE = "device";
const SCHEMA_VERSION = 1;
const SCHEMA = `
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    tag TEXT NOT NULL,
    name TEXT NOT NULL,
    rating INTEGER NOT NULL,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX accounts_by_rating ON accounts (rating DESC);
  CREATE TABLE identities (
    provider TEXT NOT NULL,
    subject TEXT NOT NULL,
    account_id INTEGER NOT NULL REFERENCES accounts (id),
    PRIMARY KEY (provider, subject)
  ) STRICT;
  CREATE TABLE matches (
    id INTEGER PRIMARY KEY,
    winner_id INTEGER NOT NULL REFERENCES accounts (id),
    loser_id INTEGER NOT NULL REFERENCES accounts (id),
    winner_score INTEGER NOT NULL,
    loser_score INTEGER NOT NULL,
    forfeit INTEGER NOT NULL,
    points INTEGER NOT NULL,
    played_at INTEGER NOT NULL
  ) STRICT;
`;
const COLUMNS = "a.id, a.tag, a.name, a.rating, a.wins, a.losses";

/** Only the hash is stored, so a leaked database does not let anyone sign in. */
const hash = (token: string): string => createHash("sha256").update(token).digest("hex");

export class AccountStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") { mkdirSync(dirname(path), { recursive: true }); }
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 2000; PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  close(): void { this.db.close(); }

  /** Makes an account and the secret key that opens it. The key cannot be read back later. */
  create(name: string): { token: string; account: Account } {
    const token = randomBytes(32).toString("base64url");
    const tag = randomBytes(2).toString("hex").toUpperCase();
    const id = this.transaction(() => {
      const { lastInsertRowid } = this.db
        .prepare("INSERT INTO accounts (tag, name, rating, created_at) VALUES (?, ?, ?, ?)")
        .run(tag, name, START_RATING, Date.now());
      this.db.prepare("INSERT INTO identities (provider, subject, account_id) VALUES (?, ?, ?)")
        .run(DEVICE, hash(token), lastInsertRowid);
      return Number(lastInsertRowid);
    });
    return { token, account: this.require(id) };
  }

  findByToken(token: unknown): Account | null {
    if (typeof token !== "string" || token === "") { return null; }
    const row = this.db.prepare(`
      SELECT ${COLUMNS} FROM accounts a JOIN identities i ON i.account_id = a.id
      WHERE i.provider = ? AND i.subject = ?`).get(DEVICE, hash(token));
    return (row as unknown as Account | undefined) ?? null;
  }

  rename(id: number, name: string): Account {
    this.db.prepare("UPDATE accounts SET name = ? WHERE id = ?").run(name, id);
    return this.require(id);
  }

  /** Saves the match and moves the points. Returns both accounts as they are afterwards. */
  record(result: RankedResult): { points: number; winner: Account; loser: Account } {
    if (result.winnerId === result.loserId) { throw new Error("an account cannot play a ranked match against itself"); }
    return this.transaction(() => {
      const points = eloGain(this.require(result.winnerId).rating, this.require(result.loserId).rating);
      this.db.prepare("UPDATE accounts SET rating = rating + ?, wins = wins + 1 WHERE id = ?").run(points, result.winnerId);
      this.db.prepare("UPDATE accounts SET rating = rating - ?, losses = losses + 1 WHERE id = ?").run(points, result.loserId);
      this.db.prepare(`
        INSERT INTO matches (winner_id, loser_id, winner_score, loser_score, forfeit, points, played_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(result.winnerId, result.loserId, result.winnerScore, result.loserScore, Number(result.forfeit), points, Date.now());
      return { points, winner: this.require(result.winnerId), loser: this.require(result.loserId) };
    });
  }

  /** The best players who have finished at least one ranked match. Equal ratings share a rank. */
  top(limit: number, myId: number | null): RankRow[] {
    const rows = this.db.prepare(`
      SELECT ${COLUMNS}, RANK() OVER (ORDER BY a.rating DESC) AS rank FROM accounts a
      WHERE a.wins + a.losses > 0 ORDER BY a.rating DESC, a.wins DESC, a.id LIMIT ?`)
      .all(limit) as unknown as (Account & { rank: number })[];
    return rows.map(({ id, ...row }) => ({ ...row, isMe: id === myId }));
  }

  summarize({ id, ...account }: Account): AccountSummary {
    if (account.wins + account.losses === 0) { return { ...account, rank: null }; }
    const { above } = this.db
      .prepare("SELECT COUNT(*) AS above FROM accounts WHERE rating > ? AND wins + losses > 0")
      .get(account.rating) as { above: number };
    return { ...account, rank: above + 1 };
  }

  private require(id: number): Account {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM accounts a WHERE a.id = ?`).get(id);
    if (!row) { throw new Error(`no account with id ${id}`); }
    return { ...row } as unknown as Account;
  }

  private migrate(): void {
    const { user_version: version } = this.db.prepare("PRAGMA user_version").get() as { user_version: number };
    if (version > SCHEMA_VERSION) { throw new Error(`the database is from a newer version (${version})`); }
    if (version === SCHEMA_VERSION) { return; }
    this.transaction(() => {
      this.db.exec(SCHEMA);
      this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    });
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = work();
      this.db.exec("COMMIT");
      return value;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
