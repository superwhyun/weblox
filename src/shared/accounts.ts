import type { RewardNote } from "./rewards.ts";

/** Account and ranking data that the server sends to the client. */
export interface AccountSummary {
  name: string;
  /** Tells apart players who picked the same nickname. */
  tag: string;
  rating: number;
  wins: number;
  losses: number;
  /** Null until the first ranked match is finished. */
  rank: number | null;
}

export interface RankRow {
  rank: number;
  name: string;
  tag: string;
  rating: number;
  wins: number;
  losses: number;
  isMe: boolean;
}

export interface SignInResponse { token: string; account: AccountSummary; }
/** Null for a guest. */
export interface AccountResponse { account: AccountSummary | null; }
export interface RankingResponse { top: RankRow[]; me: AccountSummary | null; }

export type UnrankedReason = "sameAccount" | "guest" | "error";
/** Sent when a match between two people is decided, or when beating the computer may earn a reward. */
export type RatingMessage =
  | { ranked: true; rating: number; delta: number; reward?: RewardNote }
  | { ranked: false; reason: UnrankedReason }
  | { ranked: false; reason: "computer"; reward: RewardNote };

export const ACCOUNT_PATH = "/api/account";
export const RANKING_PATH = "/api/ranking";
