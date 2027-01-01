import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AccountSummary, RankRow } from "../../shared/accounts.ts";
import type { RewardNote } from "../../shared/rewards.ts";
import { BOT_REWARD_SCHEMA, REWARD_SCHEMA, RewardLedger } from "../rewards/RewardLedger.ts";
import { Passwords, PASSWORD_SCHEMA } from "./Passwords.ts";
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

/** A wallet only joins a member who is signed in and has no wallet yet. */
export type WalletRefusal = "noAccount" | "otherWallet";

/** A key stored in the browser. Another way to sign in, such as Google, becomes another provider. */
const DEVICE = "device";
/** The address of a wallet, in lower case. */
const WALLET = "wallet";
const FIRST_SCHEMA = `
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
const WALLET_SCHEMA = `
  CREATE UNIQUE INDEX one_wallet_per_account ON identities (account_id) WHERE provider = '${WALLET}';
  ${REWARD_SCHEMA}
`;
/** Each step brings the database from the version before it to the next. Only ever add to the end. */
const MIGRATIONS = [FIRST_SCHEMA, WALLET_SCHEMA, BOT_REWARD_SCHEMA, PASSWORD_SCHEMA];
/** Leaves out accounts from before there were IDs. */
const IS_MEMBER = "EXISTS (SELECT 1 FROM passwords p WHERE p.account_id = a.id)";
const COLUMNS = "a.id, a.tag, a.name, a.rating, a.wins, a.losses";

/** Only the hash is stored, so a leaked database does not let anyone sign in. */
const hash = (token: string): string => createHash("sha256").update(token).digest("hex");

export class AccountStore {
  readonly rewards: RewardLedger;
  readonly passwords: Passwords;
  private readonly db: DatabaseSync;

  /** Without `rewardsOn`, wins are recorded but nobody is promised any coins. */
  constructor(path: string, readonly rewardsOn = false) {
    if (path !== ":memory:") { mkdirSync(dirname(path), { recursive: true }); }
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 2000; PRAGMA foreign_keys = ON;");
    this.migrate();
    this.passwords = new Passwords(this.db);
    this.rewards = new RewardLedger(this.db);
  }

  close(): void { this.db.close(); }

  findByToken(token: unknown): Account | null {
    return typeof token === "string" && token !== "" ? this.findBy(DEVICE, hash(token)) : null;
  }

  /** Makes a member and the secret key that keeps them signed in. Null when the ID is taken. */
  signUp(loginId: string, passwordHash: string, name: string): { token: string; account: Account } | null {
    if (this.passwords.find(loginId)) { return null; }
    return this.transaction(() => {
      const id = this.insert(name);
      this.passwords.add(id, loginId, passwordHash);
      return { token: this.addKey(id), account: this.require(id) };
    });
  }

  /**
   * Opens the account of a wallet whose owner has just proved it is theirs. A new wallet joins the account
   * that `token` opens, which starts to earn rewards. It never makes an account.
   */
  openWallet(wallet: string, token: string): { token: string; account: Account } | WalletRefusal {
    return this.transaction(() => {
      const current = this.findByToken(token);
      const owner = this.findBy(WALLET, wallet);
      if (owner) { return this.open(owner.id, token); }
      if (!current) { return "noAccount"; }
      if (this.walletOf(current.id) !== null) { return "otherWallet"; }
      this.addIdentity(WALLET, wallet, current.id);
      return { token, account: current };
    });
  }

  /** For someone who has proved that the account is theirs. Keeps the key they already have, if it fits. */
  open(id: number, token: string): { token: string; account: Account } {
    return { token: this.findByToken(token)?.id === id ? token : this.addKey(id), account: this.require(id) };
  }

  walletOf(id: number): string | null {
    const row = this.db.prepare("SELECT subject FROM identities WHERE provider = ? AND account_id = ?").get(WALLET, id);
    return (row as { subject: string } | undefined)?.subject ?? null;
  }

  /** The key stops working. Other keys of the same account do not. */
  revoke(token: string): void {
    this.db.prepare("DELETE FROM identities WHERE provider = ? AND subject = ?").run(DEVICE, hash(token));
  }

  rename(id: number, name: string): Account {
    this.db.prepare("UPDATE accounts SET name = ? WHERE id = ?").run(name, id);
    return this.require(id);
  }

  revokeOthers(id: number, token: string): void {
    this.db.prepare("DELETE FROM identities WHERE provider = ? AND account_id = ? AND subject <> ?").run(DEVICE, id, hash(token));
  }

  /** Saves the match, moves the points, and notes what the winner has earned. Returns both accounts as they are afterwards. */
  record(result: RankedResult, now = Date.now()): { points: number; winner: Account; loser: Account; reward?: RewardNote } {
    if (result.winnerId === result.loserId) { throw new Error("an account cannot play a ranked match against itself"); }
    return this.transaction(() => {
      const points = eloGain(this.require(result.winnerId).rating, this.require(result.loserId).rating);
      this.db.prepare("UPDATE accounts SET rating = rating + ?, wins = wins + 1 WHERE id = ?").run(points, result.winnerId);
      this.db.prepare("UPDATE accounts SET rating = rating - ?, losses = losses + 1 WHERE id = ?").run(points, result.loserId);
      const { lastInsertRowid } = this.db.prepare(`
        INSERT INTO matches (winner_id, loser_id, winner_score, loser_score, forfeit, points, played_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(result.winnerId, result.loserId, result.winnerScore, result.loserScore, Number(result.forfeit), points, now);
      const saved = { points, winner: this.require(result.winnerId), loser: this.require(result.loserId) };
      if (!this.rewardsOn) { return saved; }
      const { winnerId, loserId, winnerScore } = result;
      const match = { id: Number(lastInsertRowid), loserId, winnerScore };
      return { ...saved, reward: this.rewards.grant({ winnerId, wallet: this.walletOf(winnerId), match }, now) };
    });
  }

  /** A win against the computer changes no points. Null while rewards are switched off. */
  rewardBotWin(winnerId: number, now = Date.now()): RewardNote | null {
    if (!this.rewardsOn) { return null; }
    return this.transaction(() => this.rewards.grant({ winnerId, wallet: this.walletOf(winnerId), match: null }, now));
  }

  /** The best players who have finished at least one ranked match. Equal ratings share a rank. */
  top(limit: number, myId: number | null): RankRow[] {
    const rows = this.db.prepare(`
      SELECT ${COLUMNS}, RANK() OVER (ORDER BY a.rating DESC) AS rank FROM accounts a
      WHERE a.wins + a.losses > 0 AND ${IS_MEMBER} ORDER BY a.rating DESC, a.wins DESC, a.id LIMIT ?`)
      .all(limit) as unknown as (Account & { rank: number })[];
    return rows.map(({ id, ...row }) => ({ ...row, isMe: id === myId }));
  }

  summarize({ id, ...account }: Account): AccountSummary {
    if (account.wins + account.losses === 0) { return { ...account, rank: null }; }
    const { above } = this.db
      .prepare(`SELECT COUNT(*) AS above FROM accounts a WHERE a.rating > ? AND a.wins + a.losses > 0 AND ${IS_MEMBER}`)
      .get(account.rating) as { above: number };
    return { ...account, rank: above + 1 };
  }

  private insert(name: string): number {
    const tag = randomBytes(2).toString("hex").toUpperCase();
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO accounts (tag, name, rating, created_at) VALUES (?, ?, ?, ?)")
      .run(tag, name, START_RATING, Date.now());
    return Number(lastInsertRowid);
  }

  private addKey(id: number): string {
    const token = randomBytes(32).toString("base64url");
    this.addIdentity(DEVICE, hash(token), id);
    return token;
  }

  private addIdentity(provider: string, subject: string, id: number): void {
    this.db.prepare("INSERT INTO identities (provider, subject, account_id) VALUES (?, ?, ?)").run(provider, subject, id);
  }

  private findBy(provider: string, subject: string): Account | null {
    const row = this.db.prepare(`
      SELECT ${COLUMNS} FROM accounts a JOIN identities i ON i.account_id = a.id
      WHERE i.provider = ? AND i.subject = ?`).get(provider, subject);
    return (row as unknown as Account | undefined) ?? null;
  }

  private require(id: number): Account {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM accounts a WHERE a.id = ?`).get(id);
    if (!row) { throw new Error(`no account with id ${id}`); }
    return { ...row } as unknown as Account;
  }

  private migrate(): void {
    const { user_version: version } = this.db.prepare("PRAGMA user_version").get() as { user_version: number };
    if (version > MIGRATIONS.length) { throw new Error(`the database is from a newer version (${version})`); }
    if (version === MIGRATIONS.length) { return; }
    this.transaction(() => {
      for (const step of MIGRATIONS.slice(version)) { this.db.exec(step); }
      this.db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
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
