import "./wallet.css";
import type { AccountSummary } from "../../shared/accounts.ts";
import { BOT_LABELS } from "../../shared/bots.ts";
import { coins, REWARD_RULES, type RewardRow, type RewardStatus, type WalletResponse } from "../../shared/rewards.ts";
import { fetchWallet, loginWithWallet, logoutWallet, RequestError } from "../account.ts";
import { make } from "../dom.ts";
import { explainWalletError, watchWallets, type Wallet } from "./providers.ts";

const STATUS: Record<RewardStatus, string> = {
  pending: "보내는 중", accepted: "확정 대기", paid: "지급 완료", failed: "지급 실패",
};
const RULES = `사람이나 AI ${BOT_LABELS[REWARD_RULES.botLevel]}을 이기면 ${coins(REWARD_RULES.microsPerWin)} CGC. 하루 ${REWARD_RULES.winsPerDay}번까지이며, 같은 사람은 하루 ${REWARD_RULES.winsPerOpponentPerDay}번만 인정한다.`;
const NOT_YET = "보상 지급은 아직 준비 중이다.";
const FORBIDDEN = 403;
const TOO_MANY_REQUESTS = 429;
/** Payments take minutes to become final. */
const REFRESH_MS = 30_000;

const short = (address: string): string => `${address.slice(0, 6)}…${address.slice(-4)}`;
const day = new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

function explain(error: unknown): string {
  const status = error instanceof RequestError ? error.status : 0;
  if (status === FORBIDDEN) { return "이 주소에서는 월렛 로그인을 쓸 수 없다. 서버의 WEBLOX_ORIGIN 설정에 이 주소를 넣어야 한다."; }
  if (status === TOO_MANY_REQUESTS) { return "요청이 너무 많다. 잠시 후 다시 시도해야 한다."; }
  return explainWalletError(error) ?? "월렛 로그인에 실패했다. 다시 시도해야 한다.";
}

function rewardRow({ micros, status, at }: RewardRow): HTMLElement {
  const li = make("li", `is-${status}`);
  li.append(make("span", "", day.format(at)), make("b", "", `+${coins(micros)} CGC`), make("span", "wallet-state", STATUS[status]));
  return li;
}

/** Signing in with a wallet, and the coins won so far. Playing without one stays possible. */
export class WalletPanel {
  private readonly body = make("div");
  private readonly problem = make("p", "wallet-problem");
  private wallets: readonly Wallet[] = [];
  private state: WalletResponse | null = null;
  private timer = 0;

  /** `onAccount` runs when another account may be open. It is null after signing out. */
  constructor(before: HTMLElement, private readonly nickname: () => string, private readonly onAccount: (account: AccountSummary | null) => void) {
    const panel = make("section", "wallet");
    const title = make("h2", "", "월렛 보상");
    title.id = "wallet-title";
    panel.setAttribute("aria-labelledby", title.id);
    this.problem.setAttribute("role", "alert");
    panel.append(title, this.body, this.problem);
    before.before(panel);
    watchWallets((wallets) => { this.wallets = wallets; this.draw(); });
  }

  async refresh(): Promise<void> {
    clearTimeout(this.timer);
    try {
      this.state = await fetchWallet();
      this.draw();
    } catch (error) {
      console.error(error);
      if (!this.state) { this.body.replaceChildren(make("p", "", "월렛 정보를 불러오지 못했다.")); }
    }
    const isWaiting = this.state?.rewards.some((r) => r.status === "pending" || r.status === "accepted");
    if (isWaiting) { this.timer = window.setTimeout(() => void this.refresh(), REFRESH_MS); }
  }

  private draw(): void {
    if (!this.state) { return; }
    const { address, rewards, rewardsOn } = this.state;
    const rules = make("p", "", rewardsOn ? RULES : NOT_YET);
    if (address) {
      const who = make("p", "wallet-who", short(address));
      who.title = address;
      const list = make("ul", "wallet-list");
      list.append(...rewards.map(rewardRow));
      this.body.replaceChildren(who, rules, list, this.button("월렛 로그아웃", () => this.logout()),
        make("p", "wallet-hint", "점수와 전적은 월렛으로 다시 로그인하면 그대로 나온다."));
      return;
    }
    if (this.wallets.length === 0) {
      const link = make("a", "", "MetaMask 설치");
      link.href = "https://metamask.io/download";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const missing = make("p", "", "이 브라우저에서 월렛을 찾지 못했다. ");
      missing.append(link);
      this.body.replaceChildren(rules, missing);
      return;
    }
    this.body.replaceChildren(rules, ...this.wallets.map((w) => this.button(`${w.name} 로그인`, () => this.login(w))),
      make("p", "wallet-hint", "이름과 점수는 그대로 이어진다. 서명만 하며 비용은 없다."));
  }

  private button(label: string, run: () => Promise<void>): HTMLButtonElement {
    const button = make("button", "quiet", label);
    button.type = "button";
    button.onclick = async () => {
      const buttons = this.body.querySelectorAll("button");
      buttons.forEach((b) => { b.disabled = true; });
      this.problem.textContent = "";
      try {
        await run();
      } catch (error) {
        console.error(error);
        this.problem.textContent = explain(error);
      } finally {
        buttons.forEach((b) => { b.disabled = false; });
      }
    };
    return button;
  }

  private async login({ provider }: Wallet): Promise<void> {
    this.onAccount(await loginWithWallet(provider, this.nickname()));
    await this.refresh();
  }

  private async logout(): Promise<void> {
    await logoutWallet();
    this.onAccount(null);
    await this.refresh();
  }
}
