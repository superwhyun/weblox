import { Metanomic } from "@metanomic/game-sdk";
import { Balances } from "./Balances.ts";

const API_URL = "https://metanomics.metaverse-standards.kr/v1";
const ASSET_ID = "common-game-credit";
/** Ronin Saigon testnet, where the coin lives. */
const CHAIN_ID = 202601;

type Env = Record<string, string | undefined>;

/** Null without a game ID and key. Wallet login works either way; only the payments need them. */
export function rewardBank(env: Env = process.env): Metanomic | null {
  const { METANOMIC_GAME_ID: gameId, METANOMIC_GAME_KEY: key } = env;
  if (!gameId && !key) { return null; }
  if (!gameId || !key) { throw new Error("set both METANOMIC_GAME_ID and METANOMIC_GAME_KEY, or neither"); }
  return Metanomic.fromEnv({ ...env, METANOMIC_API_URL: env.METANOMIC_API_URL || API_URL });
}

export const apiUrl = (env: Env = process.env): string => (env.METANOMIC_API_URL || API_URL).replace(/\/+$/, "");

/** Works without a key, because balances are public. */
export const balances = (env: Env = process.env): Balances =>
  new Balances(apiUrl(env), env.METANOMIC_ASSET_ID || ASSET_ID);

export function chainId(env: Env = process.env): number {
  const id = Number(env.METANOMIC_CHAIN_ID || CHAIN_ID);
  if (!Number.isSafeInteger(id) || id <= 0) { throw new Error("METANOMIC_CHAIN_ID must be a positive whole number"); }
  return id;
}

/** Addresses, besides this computer itself, where players may sign in with a wallet. */
export const walletOrigins = (env: Env = process.env): string[] =>
  (env.WEBLOX_ORIGIN ?? "").split(",").map((o) => o.trim()).filter(Boolean).map((o) => new URL(o).origin);
