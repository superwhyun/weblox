import { RANKING_PATH, SIGN_IN_PATH, type AccountSummary, type RankingResponse, type SignInResponse } from "../shared/accounts.ts";
import {
  WALLET_CHALLENGE_PATH, WALLET_LOGIN_PATH, WALLET_LOGOUT_PATH, WALLET_PATH, type ChallengeResponse, type WalletResponse,
} from "../shared/rewards.ts";
import { connect, sign, type Provider } from "./wallet/providers.ts";

const TOKEN_KEY = "weblox.account";
/** The nickname account that was open before a wallet opened another one. Signing out brings it back. */
const NICKNAME_KEY = "weblox.account.nickname";

export class RequestError extends Error {
  constructor(path: string, readonly status: number) { super(`${path} answered ${status}`); }
}

/** What the game server needs to know about the player. Without a token the match is not ranked. */
export interface Identity { name: string; token?: string; }

const authHeader = (): Record<string, string> => {
  const token = localStorage.getItem(TOKEN_KEY);
  return token ? { Authorization: `Bearer ${token}` } : {};
};

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, { ...init, headers: { ...init.headers, ...authHeader() } });
  if (!response.ok) { throw new RequestError(path, response.status); }
  return response;
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => await (await send(path, init)).json() as T;
const post = (body: object): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

/** Opens the account kept in this browser, or makes one on the first visit. */
export async function signIn(name: string): Promise<Identity> {
  const { token, account } = await request<SignInResponse>(SIGN_IN_PATH, post({ name }));
  localStorage.setItem(TOKEN_KEY, token);
  return { name: account.name, token };
}

export const fetchRanking = (): Promise<RankingResponse> => request<RankingResponse>(RANKING_PATH);
export const fetchWallet = (): Promise<WalletResponse> => request<WalletResponse>(WALLET_PATH);

/** The wallet signs a text from the server. It never sends a transaction. */
export async function loginWithWallet(provider: Provider, name: string): Promise<AccountSummary> {
  const address = await connect(provider);
  const { nonce, message } = await request<ChallengeResponse>(WALLET_CHALLENGE_PATH, post({ address }));
  const signature = await sign(provider, address, message);
  const { token, account } = await request<SignInResponse>(WALLET_LOGIN_PATH, post({ nonce, signature, name }));
  const before = localStorage.getItem(TOKEN_KEY);
  if (before && before !== token) { localStorage.setItem(NICKNAME_KEY, before); }
  localStorage.setItem(TOKEN_KEY, token);
  return account;
}

export async function logoutWallet(): Promise<void> {
  await send(WALLET_LOGOUT_PATH, { method: "POST" });
  const before = localStorage.getItem(NICKNAME_KEY);
  localStorage.removeItem(NICKNAME_KEY);
  if (before) { localStorage.setItem(TOKEN_KEY, before); } else { localStorage.removeItem(TOKEN_KEY); }
}
