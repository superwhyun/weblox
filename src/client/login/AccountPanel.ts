import "./account.css";
import type { AccountSummary } from "../../shared/accounts.ts";
import { BOT_LABELS } from "../../shared/bots.ts";
import { MAX_ID_LENGTH, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type MeResponse } from "../../shared/login.ts";
import { coins, REWARD_RULES, type RewardRow, type RewardStatus } from "../../shared/rewards.ts";
import { changePassword, changePasswordWithWallet, fetchMe, logIn, loginWithWallet, logOut, signUp } from "../account.ts";
import { make } from "../dom.ts";
import { explain } from "./explain.ts";
import { watchWallets, type Wallet } from "./providers.ts";

const STATUS: Record<RewardStatus, string> = {
  pending: "지급 대기", accepted: "확정 대기", paid: "지급 완료", failed: "지급 실패",
};
const RULES = `사람이나 AI ${BOT_LABELS[REWARD_RULES.botLevel]}을 이기면 ${coins(REWARD_RULES.microsPerWin)} CGC. 하루 ${REWARD_RULES.winsPerDay}번까지이며, 같은 사람은 하루 ${REWARD_RULES.winsPerOpponentPerDay}번만 인정한다.`;
const NOTICE = "보상으로 지급되는 CGC는 테스트넷 코인으로 환금성이 없으며, 언제든 공지 없이 사라질 수 있다.";
/** Payments take minutes to become final. */
const REFRESH_MS = 30_000;

const short = (address: string): string => `${address.slice(0, 6)}…${address.slice(-4)}`;
const day = new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const hint = (text: string): HTMLElement => make("p", "account-hint", text);

function rewardRow({ micros, status, at }: RewardRow): HTMLElement {
  const li = make("li", `is-${status}`);
  li.append(make("span", "", day.format(at)), make("b", "", `+${coins(micros)} CGC`), make("span", "reward-state", STATUS[status]));
  return li;
}

function field(label: string, name: string, autocomplete: AutoFill): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = make("input");
  input.id = `account-${name}`;
  input.name = name;
  input.autocomplete = autocomplete;
  input.required = true;
  const el = make("label", "", label);
  el.htmlFor = input.id;
  return { label: el, input };
}
function passwordField(label: string, name: string, autocomplete: AutoFill): ReturnType<typeof field> {
  const made = field(label, name, autocomplete);
  made.input.type = "password";
  made.input.minLength = MIN_PASSWORD_LENGTH;
  made.input.maxLength = MAX_PASSWORD_LENGTH;
  return made;
}

/** Signing up and in, the wallet, and the coins won. Guests can ignore all of it. */
export class AccountPanel {
  private readonly panel = make("section", "account");
  private readonly body = make("div");
  private readonly problem = make("p", "account-problem");
  private wallets: readonly Wallet[] = [];
  private me: MeResponse | null = null;
  private timer = 0;

  /** `onAccount` gets null when the name field should stay as it is. */
  constructor(before: HTMLElement, private readonly nickname: () => string, private readonly onAccount: (account: AccountSummary | null) => void) {
    const title = make("h2", "", "계정과 보상");
    title.id = "account-title";
    this.panel.setAttribute("aria-labelledby", title.id);
    this.problem.setAttribute("role", "alert");
    this.panel.append(title, this.body, this.problem);
    before.before(this.panel);
    watchWallets((wallets) => { this.wallets = wallets; this.draw(); });
  }

  /** Hidden during a match, because the seat belongs to the account that joined. */
  show(on: boolean): void { this.panel.hidden = !on; }

  async refresh(): Promise<void> {
    clearTimeout(this.timer);
    try {
      this.me = await fetchMe();
      this.draw();
    } catch (error) {
      console.error(error);
      if (!this.me) { this.body.replaceChildren(make("p", "", "계정 정보를 불러오지 못했다.")); }
    }
    if (this.me?.rewards.some((r) => r.status === "pending" || r.status === "accepted")) {
      this.timer = window.setTimeout(() => void this.refreshQuietly(), REFRESH_MS);
    }
  }

  /** Drawing again would throw away what someone is typing. */
  private async refreshQuietly(): Promise<void> {
    if (this.body.querySelector("input:focus")) { this.timer = window.setTimeout(() => void this.refreshQuietly(), REFRESH_MS); return; }
    await this.refresh();
  }

  private draw(): void {
    if (!this.me) { return; }
    this.body.replaceChildren(...(this.me.loginId === null ? this.signedOut() : this.signedIn(this.me)));
  }

  private signedOut(): HTMLElement[] {
    return [
      make("p", "", "게스트로 바로 시작할 수 있다. 로그인하면 전적이 쌓이고, 월렛까지 연결하면 보상도 받는다."),
      this.loginForm(),
      ...this.walletButtons("로그인", (w) => this.login(loginWithWallet(w.provider))),
      hint("월렛 로그인은 아이디에 연결해 둔 월렛만 된다."),
    ];
  }

  private signedIn({ loginId, address, rewards, rewardsOn }: MeResponse): HTMLElement[] {
    const rules = make("p", "", rewardsOn ? RULES : "보상 지급은 아직 준비 중이다.");
    const notice = make("p", "account-notice", NOTICE);
    const parts: HTMLElement[] = [make("p", "account-who", `아이디 ${loginId}`)];
    if (address) {
      const wallet = make("p", "account-who account-wallet", `월렛 ${short(address)}`);
      wallet.title = address;
      const list = make("ul", "reward-list");
      list.append(...rewards.map(rewardRow));
      parts.push(wallet, rules, notice, list);
    } else {
      parts.push(rules, hint("월렛을 연결한 뒤에 이긴 경기부터 보상을 받는다. 연결하면 월렛만으로도 로그인할 수 있다. 서명만 하며 비용은 없다."), notice,
        ...this.walletButtons("연결", (w) => this.login(loginWithWallet(w.provider))));
    }
    return [...parts, this.passwordForm(address !== null), this.button("로그아웃", async () => { await logOut(); await this.changed(null); })];
  }

  private loginForm(): HTMLElement {
    const form = make("form");
    const id = field("아이디", "id", "username");
    id.input.minLength = 2;
    id.input.maxLength = MAX_ID_LENGTH;
    id.input.placeholder = "한글, 영문, 숫자 2자 이상";
    const password = passwordField("비밀번호", "password", "current-password");
    password.input.placeholder = `${MIN_PASSWORD_LENGTH}자 이상`;
    const create = async () => {
      if (form.reportValidity()) { await this.login(signUp(id.input.value, password.input.value, this.nickname())); }
    };
    const enter = () => this.login(logIn(id.input.value, password.input.value));
    const row = make("div", "account-row");
    const go = this.button("로그인", enter);
    go.type = "submit";
    go.onclick = null;
    row.append(go, this.button("회원가입", create));
    form.onsubmit = (e) => { e.preventDefault(); void this.run(enter); };
    form.append(id.label, id.input, password.label, password.input, row);
    return form;
  }

  private passwordForm(hasWallet: boolean): HTMLElement {
    const details = make("details");
    const form = make("form");
    const current = passwordField("지금 비밀번호", "current", "current-password");
    const next = passwordField("새 비밀번호", "next", "new-password");
    const save = this.button("바꾸기", async () => {});
    save.type = "submit";
    save.onclick = null;
    form.onsubmit = (e) => {
      e.preventDefault();
      void this.run(async () => { await changePassword(current.input.value, next.input.value); await this.changed(null); });
    };
    form.append(current.label, current.input, next.label, next.input, save);
    if (hasWallet) {
      form.append(hint("비밀번호를 잊었으면 새 비밀번호만 적고 월렛으로 확인한다."),
        ...this.walletButtons("으로 확인하고 바꾸기", async (w) => {
          if (!next.input.reportValidity()) { return; }
          await changePasswordWithWallet(w.provider, next.input.value);
          await this.changed(null);
        }));
    }
    details.append(make("summary", "", "비밀번호 바꾸기"), form);
    return details;
  }

  private walletButtons(action: string, use: (wallet: Wallet) => Promise<void>): HTMLElement[] {
    if (this.wallets.length > 0) { return this.wallets.map((w) => this.button(`${w.name} ${action}`, () => use(w))); }
    const link = make("a", "", "MetaMask 설치");
    link.href = "https://metamask.io/download";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const missing = make("p", "", "이 브라우저에서 월렛을 찾지 못했다. ");
    missing.append(link);
    return [missing];
  }

  private button(label: string, run: () => Promise<void>): HTMLButtonElement {
    const button = make("button", "quiet", label);
    button.type = "button";
    button.onclick = () => void this.run(run);
    return button;
  }

  private async run(work: () => Promise<void>): Promise<void> {
    const buttons = this.body.querySelectorAll("button");
    buttons.forEach((b) => { b.disabled = true; });
    this.problem.textContent = "";
    try {
      await work();
    } catch (error) {
      console.error(error);
      this.problem.textContent = explain(error);
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  }

  private async login(attempt: Promise<AccountSummary>): Promise<void> { await this.changed(await attempt); }

  private async changed(account: AccountSummary | null): Promise<void> {
    this.onAccount(account);
    await this.refresh();
  }
}
