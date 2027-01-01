import { randomBytes } from "node:crypto";
import { getAddress, isAddress, isHex, recoverMessageAddress } from "viem";
import { createSiweMessage } from "viem/siwe";
import type { ChallengeResponse } from "../../shared/rewards.ts";

const VALID_MS = 5 * 60_000;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Wallets check this text against a standard (EIP-4361) that allows only ASCII. */
const STATEMENT = "Sign in to WEBLOX. This costs nothing and does not move any coins.";

interface Challenge { address: string; message: string; expiresAt: number; }

/** Proves that someone holds the key of a wallet, by having them sign a text that works once. */
export class WalletLogin {
  private challenges: ReadonlyMap<string, Challenge> = new Map();

  constructor(private readonly chainId: number, private readonly origins: readonly string[]) {}

  /**
   * The address of the page goes into the text, and wallets warn when it does not match.
   * Accepting any page would let a fake one pass signatures on to the real game.
   */
  isTrusted(origin: unknown): origin is string {
    if (typeof origin !== "string" || !URL.canParse(origin)) { return false; }
    return this.origins.includes(origin) || LOOPBACK.has(new URL(origin).hostname);
  }

  /** Null when the address is not valid. */
  challenge(raw: unknown, origin: string, now = Date.now()): ChallengeResponse | null {
    if (typeof raw !== "string" || !isAddress(raw, { strict: false })) { return null; }
    const address = getAddress(raw);
    const nonce = randomBytes(16).toString("hex");
    const expiresAt = now + VALID_MS;
    const message = createSiweMessage({
      address, nonce, chainId: this.chainId, domain: new URL(origin).host, uri: origin, version: "1",
      statement: STATEMENT, issuedAt: new Date(now), expirationTime: new Date(expiresAt),
    });
    const fresh = [...this.challenges].filter(([, c]) => c.expiresAt > now);
    this.challenges = new Map([...fresh, [nonce, { address, message, expiresAt }]]);
    return { nonce, message };
  }

  /** The wallet that signed, in lower case. Null when anything is wrong. Each challenge gets one try. */
  async verify(nonce: unknown, signature: unknown, now = Date.now()): Promise<string | null> {
    const challenge = typeof nonce === "string" ? this.challenges.get(nonce) : undefined;
    if (!challenge) { return null; }
    this.challenges = new Map([...this.challenges].filter(([key]) => key !== nonce));
    if (challenge.expiresAt <= now || !isHex(signature)) { return null; }
    const signer = await recoverMessageAddress({ message: challenge.message, signature }).catch(() => null);
    return signer === challenge.address ? signer.toLowerCase() : null;
  }
}
