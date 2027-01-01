/** Finds wallet extensions such as MetaMask and asks them to sign. */
export interface Provider { request(args: { method: string; params?: unknown[] }): Promise<unknown>; }
export interface Wallet { name: string; provider: Provider; }

const MAX_NAME = 30;
const REJECTED = 4001;
const ALREADY_ASKING = -32002;

const isProvider = (value: unknown): value is Provider => typeof (value as Provider | null)?.request === "function";

/** Wallets announce themselves (EIP-6963), at once or whenever they have loaded. */
export function watchWallets(onChange: (wallets: readonly Wallet[]) => void): void {
  let found: readonly Wallet[] = [];
  const old = (window as { ethereum?: unknown }).ethereum;
  /** The older way, for wallets that do not announce themselves. */
  const fallback: readonly Wallet[] = isProvider(old) ? [{ name: "월렛", provider: old }] : [];
  const report = (): void => onChange(found.length > 0 ? found : fallback);
  window.addEventListener("eip6963:announceProvider", (event) => {
    const { info, provider } = (event as CustomEvent).detail ?? {};
    if (!isProvider(provider) || typeof info?.name !== "string" || found.some((w) => w.provider === provider)) { return; }
    found = [...found, { name: info.name.slice(0, MAX_NAME), provider }];
    report();
  });
  report();
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

export async function connect(provider: Provider): Promise<string> {
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  const address: unknown = Array.isArray(accounts) ? accounts[0] : null;
  if (typeof address !== "string") { throw new Error("the wallet shared no address"); }
  return address;
}

export async function sign(provider: Provider, address: string, message: string): Promise<string> {
  const hex = [...new TextEncoder().encode(message)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const signature = await provider.request({ method: "personal_sign", params: [`0x${hex}`, address] });
  if (typeof signature !== "string") { throw new Error("the wallet returned no signature"); }
  return signature;
}

/** What the wallet's own error code means, or null when it is not one of these. */
export function explainWalletError(error: unknown): string | null {
  const code = Number((error as { code?: unknown } | null)?.code);
  if (code === REJECTED) { return "월렛에서 요청을 취소했다."; }
  if (code === ALREADY_ASKING) { return "월렛에 처리하지 않은 요청이 있다. 월렛을 열어 확인해야 한다."; }
  return null;
}
