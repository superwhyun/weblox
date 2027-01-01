import { createPublicClient, formatUnits, http, isAddress, parseAbi, type Address } from "viem";

const ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const TIMEOUT_MS = 5_000;
/** Long enough that reloading the page does not reach the blockchain each time. */
const KEEP_MS = 15_000;
const KEEP_COIN_MS = 10 * 60_000;

interface Coin { rpcUrl: string; token: Address; decimals: number; }

/** Where the coin lives, as the reward server tells it. It may move to another contract one day. */
async function findCoin(apiUrl: string, assetId: string): Promise<Coin> {
  const response = await fetch(`${apiUrl}/assets`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) { throw new Error(`the reward server answered ${response.status}`); }
  const { assets } = await response.json() as { assets?: any[] };
  const asset = assets?.find((a) => a.assetId === assetId);
  const live = asset?.deployments?.find((d: any) => d.id === asset.activeDeploymentId);
  if (!live || !URL.canParse(live.rpcUrl) || !isAddress(live.token, { strict: false }) || !Number.isInteger(asset.decimals)) {
    throw new Error(`the reward server does not describe ${assetId}`);
  }
  return { rpcUrl: live.rpcUrl, token: live.token, decimals: asset.decimals };
}

async function readBalance({ rpcUrl, token, decimals }: Coin, wallet: string): Promise<string> {
  const client = createPublicClient({ transport: http(rpcUrl, { timeout: TIMEOUT_MS, retryCount: 1 }) });
  const units = await client.readContract({ address: token, abi: ABI, functionName: "balanceOf", args: [wallet as Address] });
  return formatUnits(units, decimals);
}

/** How many coins a wallet holds right now, wherever they came from. Anyone may read this from the blockchain. */
export class Balances {
  private coin: { value: Promise<Coin>; until: number } | null = null;
  private known: ReadonlyMap<string, { value: Promise<string>; until: number }> = new Map();

  constructor(private readonly apiUrl: string, private readonly assetId: string) {}

  /** An exact decimal number as text, such as "12.5". Rejects when it cannot be read, and never guesses. */
  of(wallet: string, now = Date.now()): Promise<string> {
    const recent = this.known.get(wallet);
    if (recent && recent.until > now) { return recent.value; }
    const value = this.findCoin(now).then((coin) => readBalance(coin, wallet));
    const fresh = [...this.known].filter(([, k]) => k.until > now);
    this.known = new Map([...fresh, [wallet, { value, until: now + KEEP_MS }]]);
    return value;
  }

  private findCoin(now: number): Promise<Coin> {
    if (this.coin && this.coin.until > now) { return this.coin.value; }
    const value = findCoin(this.apiUrl, this.assetId);
    this.coin = { value, until: now + KEEP_COIN_MS };
    value.catch(() => { this.coin = null; });
    return value;
  }
}
