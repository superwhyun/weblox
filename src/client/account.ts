import {
  ACCOUNT_PATH, RANKING_PATH, type AccountResponse, type AccountSummary, type RankingResponse, type SignInResponse,
} from "../shared/accounts.ts";
import {
  BALANCE_PATH, LOGIN_PATH, LOGOUT_PATH, ME_PATH, PASSWORD_PATH, SIGN_UP_PATH, WALLET_CHALLENGE_PATH, WALLET_LOGIN_PATH,
  type BalanceResponse, type ChallengeResponse, type MeResponse,
} from "../shared/login.ts";
import { SHOP_PATH, SKINS_PATH, type OwnedSkins, type ShopResponse, type SkinsResponse } from "../shared/skins.ts";
import { VERSION_PATH, type Build, type VersionResponse } from "../shared/build.ts";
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

/** Members play under the name of their account. What a guest typed is only used without a valid key. */
export function identity(guestName: string): Identity {
  const token = localStorage.getItem(TOKEN_KEY);
  return token ? { name: guestName, token } : { name: guestName };
}
/** Whether someone was signed in when this browser was last used. The server may see it differently. */
export const hasKey = (): boolean => localStorage.getItem(TOKEN_KEY) !== null;

export const rename = async (name: string): Promise<AccountResponse> => request<AccountResponse>(ACCOUNT_PATH, post({ name }));

export const fetchRanking = (): Promise<RankingResponse> => request<RankingResponse>(RANKING_PATH);
export const fetchMe = (): Promise<MeResponse> => request<MeResponse>(ME_PATH);
export const fetchBalance = async (): Promise<string> => (await request<BalanceResponse>(BALANCE_PATH)).amount;
/** Weapon skins whose NFTs are in the player's wallet. */
export const fetchSkins = async (): Promise<OwnedSkins> => (await request<SkinsResponse>(SKINS_PATH)).owned;
export const fetchShop = (): Promise<ShopResponse> => request<ShopResponse>(SHOP_PATH);
export const fetchBuild = async (): Promise<Build | null> => (await request<VersionResponse>(VERSION_PATH)).build;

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
