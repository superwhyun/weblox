import {
  ACCOUNT_PATH, RANKING_PATH, type AccountResponse, type AccountSummary, type RankingResponse, type SignInResponse,
} from "../shared/accounts.ts";
import {
  LOGIN_PATH, LOGOUT_PATH, ME_PATH, PASSWORD_PATH, SIGN_UP_PATH, WALLET_CHALLENGE_PATH, WALLET_LOGIN_PATH, type ChallengeResponse, type MeResponse,
} from "../shared/login.ts";
import { connect, sign, type Provider } from "./login/providers.ts";

const TOKEN_KEY = "weblox.account";

export class RequestError extends Error {
  /** `code` is a LoginProblem when the server had one to give. */
  constructor(path: string, status: number, readonly code: string) { super(`${path} answered ${status} ${code}`); }
}

/** What the game server needs to know about the player. Without a token the match is not ranked. */
export interface Identity { name: string; token?: string; }

const authHeader = (): Record<string, string> => {
  const token = localStorage.getItem(TOKEN_KEY);
  return token ? { Authorization: `Bearer ${token}` } : {};
};

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, { ...init, headers: { ...init.headers, ...authHeader() } });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: unknown } | null;
    throw new RequestError(path, response.status, String(body?.error ?? ""));
  }
  return response;
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => await (await send(path, init)).json() as T;
const post = (body: object): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

/** Called before every game. A guest gets no token, and the match is not recorded. */
export async function identify(name: string): Promise<Identity> {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) { return { name }; }
  const { account } = await request<AccountResponse>(ACCOUNT_PATH, post({ name }));
  return account ? { name: account.name, token } : { name };
}

export const fetchRanking = (): Promise<RankingResponse> => request<RankingResponse>(RANKING_PATH);
export const fetchMe = (): Promise<MeResponse> => request<MeResponse>(ME_PATH);

function keep({ token, account }: SignInResponse): AccountSummary {
  localStorage.setItem(TOKEN_KEY, token);
  return account;
}

export const logIn = async (id: string, password: string): Promise<AccountSummary> =>
  keep(await request<SignInResponse>(LOGIN_PATH, post({ id, password })));

export const signUp = async (id: string, password: string, name: string): Promise<AccountSummary> =>
  keep(await request<SignInResponse>(SIGN_UP_PATH, post({ id, password, name })));

export const changePassword = async (current: string, password: string): Promise<void> => {
  await send(PASSWORD_PATH, post({ current, password }));
};

/** The wallet signs a text from the server. It never sends a transaction. */
async function prove(provider: Provider): Promise<{ nonce: string; signature: string }> {
  const address = await connect(provider);
  const { nonce, message } = await request<ChallengeResponse>(WALLET_CHALLENGE_PATH, post({ address }));
  return { nonce, signature: await sign(provider, address, message) };
}

export const changePasswordWithWallet = async (provider: Provider, password: string): Promise<void> => {
  await send(PASSWORD_PATH, post({ ...await prove(provider), password }));
};

/** Joins the wallet to the open account if it is new, and otherwise opens the account it belongs to. */
export const loginWithWallet = async (provider: Provider): Promise<AccountSummary> =>
  keep(await request<SignInResponse>(WALLET_LOGIN_PATH, post(await prove(provider))));

export async function logOut(): Promise<void> {
  await send(LOGOUT_PATH, { method: "POST" });
  localStorage.removeItem(TOKEN_KEY);
}
