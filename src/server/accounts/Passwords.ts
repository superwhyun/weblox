import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const PASSWORD_SCHEMA = `
  CREATE TABLE passwords (
    account_id INTEGER PRIMARY KEY REFERENCES accounts (id),
    login_id TEXT NOT NULL UNIQUE,
    hash TEXT NOT NULL
  ) STRICT;
  -- Accounts used to be just a nickname kept in one browser. Their records stay in the file, but nobody can open
  -- them any more, they are not ranked, and a wallet that belonged to one is free to join a member.
  DELETE FROM identities;
`;
/** Takes about 32 MB and a tenth of a second per guess. It runs beside the game loop, not inside it. */
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const KEY_BYTES = 32;
const SALT_BYTES = 16;

const derive = (password: string, salt: Buffer): Promise<Buffer> => new Promise((resolve, reject) => {
  scrypt(password.normalize("NFC"), salt, KEY_BYTES, COST, (error, key) => (error ? reject(error) : resolve(key)));
});

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  return `${salt.toString("base64")}.${(await derive(password, salt)).toString("base64")}`;
}

/** Without a stored hash it does the same work, so that the time taken does not tell which IDs exist. */
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  const [salt, key] = (stored ?? "").split(".").map((part) => Buffer.from(part, "base64"));
  const actual = await derive(password, stored && salt ? salt : randomBytes(SALT_BYTES));
  return stored !== null && key?.length === KEY_BYTES && timingSafeEqual(actual, key);
}

/** The ID and the password hash of accounts that have them. The ID never changes once it is set. */
export class Passwords {
  constructor(private readonly db: DatabaseSync) {}

  idOf(accountId: number): string | null {
    const row = this.db.prepare("SELECT login_id AS loginId FROM passwords WHERE account_id = ?").get(accountId);
    return (row as { loginId: string } | undefined)?.loginId ?? null;
  }

  find(loginId: string): { accountId: number; hash: string } | null {
    const row = this.db.prepare("SELECT account_id AS accountId, hash FROM passwords WHERE login_id = ?").get(loginId);
    return (row as { accountId: number; hash: string } | undefined) ?? null;
  }

  add(accountId: number, loginId: string, hash: string): void {
    this.db.prepare("INSERT INTO passwords (account_id, login_id, hash) VALUES (?, ?, ?)").run(accountId, loginId, hash);
  }

  change(accountId: number, hash: string): void {
    this.db.prepare("UPDATE passwords SET hash = ? WHERE account_id = ?").run(hash, accountId);
  }
}
