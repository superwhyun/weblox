import type { RewardRow } from "./rewards.ts";

/**
 * What the browser shows about its player. Guests can play, but nothing is recorded.
 * Members have an ID and a password, and are ranked. Members with a wallet are paid for wins.
 */
export interface MeResponse {
  /** Null for a guest. */
  loginId: string | null;
  /** The nickname that other players see. */
  name: string | null;
  address: string | null;
  rewardsOn: boolean;
  rewards: RewardRow[];
  /** Won, but not final on the blockchain yet. */
  openMicros: number;
}
/** What the wallet holds, as exact text such as "12.5". */
export interface BalanceResponse { amount: string; }
export interface ChallengeResponse { nonce: string; message: string; }

/** Codes the client has an explanation for. */
export type LoginProblem =
  | "originNotAllowed" | "tooMany" | "badAddress" | "badSignature" | "noAccount" | "otherWallet"
  | "badId" | "badPassword" | "idTaken" | "wrongPassword";

export const ME_PATH = "/api/me";
export const BALANCE_PATH = "/api/balance";
export const LOGIN_PATH = "/api/login";
export const SIGN_UP_PATH = "/api/signup";
export const LOGOUT_PATH = "/api/logout";
export const PASSWORD_PATH = "/api/password";
export const WALLET_CHALLENGE_PATH = "/api/wallet/challenge";
export const WALLET_LOGIN_PATH = "/api/wallet/login";

export const MAX_ID_LENGTH = 20;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
const ID = /^[a-z0-9_가-힣]{2,20}$/;

/** Upper and lower case count as the same ID. Null when it is not allowed. */
export function cleanLoginId(raw: unknown): string | null {
  if (typeof raw !== "string") { return null; }
  const id = raw.normalize("NFC").trim().toLowerCase();
  return ID.test(id) ? id : null;
}
export const isGoodPassword = (raw: unknown): raw is string =>
  typeof raw === "string" && raw.length >= MIN_PASSWORD_LENGTH && raw.length <= MAX_PASSWORD_LENGTH;
