import type { BotLevel } from "./bots.ts";

/** Coins paid to winners who signed in with a wallet. The server decides; the client only explains. */
export const MICROS = 1_000_000;

export const REWARD_RULES = {
  /** One millionth of a coin, so that no amount is ever a fraction. */
  microsPerWin: 1 * MICROS,
  /** Wins against people and against the computer together. */
  winsPerDay: 3,
  winsPerOpponentPerDay: 1,
  /** The only computer opponent worth a reward. */
  botLevel: "hard" as BotLevel,
  /** An opponent who leaves early does not earn the winner anything. */
  minRoundsWon: 3,
  /** For the whole server, whoever wins. This is the most that cheating can cost in a day. */
  microsPerDay: 50 * MICROS,
} as const;

/** `pending` is not sent yet, `accepted` waits for the blockchain, and only `paid` is final. */
export type RewardStatus = "pending" | "accepted" | "paid" | "failed";
export type NoRewardReason = "noWallet" | "tooShort" | "sameOpponent" | "dailyLimit" | "serverLimit";
export type RewardNote = { micros: number } | { reason: NoRewardReason };

export interface RewardRow { micros: number; status: RewardStatus; at: number; }
export interface WalletResponse { rewardsOn: boolean; address: string | null; rewards: RewardRow[]; }
export interface ChallengeResponse { nonce: string; message: string; }

export const WALLET_PATH = "/api/wallet";
export const WALLET_CHALLENGE_PATH = "/api/wallet/challenge";
export const WALLET_LOGIN_PATH = "/api/wallet/login";
export const WALLET_LOGOUT_PATH = "/api/wallet/logout";

/** 1500000 becomes "1.5". */
export const coins = (micros: number): string => String(micros / MICROS);
/** 1500000 becomes "1.500000", the form that the reward server expects. */
export const exactCoins = (micros: number): string =>
  `${Math.floor(micros / MICROS)}.${String(micros % MICROS).padStart(6, "0")}`;
