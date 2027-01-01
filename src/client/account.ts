import { RANKING_PATH, SIGN_IN_PATH, type RankingResponse, type SignInResponse } from "../shared/accounts.ts";

const TOKEN_KEY = "weblox.account";

/** What the game server needs to know about the player. Without a token the match is not ranked. */
export interface Identity { name: string; token?: string; }

const authHeader = (): Record<string, string> => {
  const token = localStorage.getItem(TOKEN_KEY);
  return token ? { Authorization: `Bearer ${token}` } : {};
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...init, headers: { ...init.headers, ...authHeader() } });
  if (!response.ok) { throw new Error(`${path} answered ${response.status}`); }
  return await response.json() as T;
}

/** Opens the account kept in this browser, or makes one on the first visit. */
export async function signIn(name: string): Promise<Identity> {
  const { token, account } = await request<SignInResponse>(SIGN_IN_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  localStorage.setItem(TOKEN_KEY, token);
  return { name: account.name, token };
}

export const fetchRanking = (): Promise<RankingResponse> => request<RankingResponse>(RANKING_PATH);
