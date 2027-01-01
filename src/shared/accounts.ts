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
export interface RankingResponse { top: RankRow[]; me: AccountSummary | null; }

export type UnrankedReason = "sameAccount" | "guest" | "error";
/** Sent to each player when a match between two people is decided. */
export type RatingMessage =
  | { ranked: true; rating: number; delta: number; reward?: RewardNote }
  | { ranked: false; reason: UnrankedReason };

export const SIGN_IN_PATH = "/api/account";
export const RANKING_PATH = "/api/ranking";
