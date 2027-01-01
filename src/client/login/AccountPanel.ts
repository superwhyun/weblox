import "./account.css";
import { BOT_LABELS } from "../../shared/bots.ts";
import { MAX_NAME_LENGTH } from "../../shared/constants.ts";
import { MAX_ID_LENGTH, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type MeResponse } from "../../shared/login.ts";
import { coins, REWARD_RULES, type RewardRow, type RewardStatus } from "../../shared/rewards.ts";
import { changePassword, changePasswordWithWallet, fetchBalance, fetchMe, logIn, loginWithWallet, logOut, rename, signUp } from "../account.ts";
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
/** Exact numbers stay text until here. Cuts nothing off, because the coin has six decimals. */
const amount = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 6 });
const hint = (text: string): HTMLElement => make("p", "account-hint", text);

function rewardRow({ micros, status, at }: RewardRow): HTMLElement {
  const li = make("li", `is-${status}`);
  li.append(make("span", "", day.format(at)), make("b", "", `+${coins(micros)} CGC`), make("span", "reward-state", STATUS[status]));
  return li;
}

function field(label: string, name: string, autocomplete: string): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = make("input");
  input.id = `account-${name}`;
  input.name = name;
  input.setAttribute("autocomplete", autocomplete);
  input.required = true;
  const el = make("label", "", label);
  el.htmlFor = input.id;
  return { label: el, input };
}
function passwordField(label: string, name: string, autocomplete: string): ReturnType<typeof field> {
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
  private readonly balance = make("strong", "", "확인하는 중");
  private wallets: readonly Wallet[] = [];
  private me: MeResponse | null = null;
  private timer = 0;

  /** `onLoad` runs whenever the server has said who is signed in, `onChange` after the player changed something. */
  constructor(before: HTMLElement, private readonly nickname: () => string,
    private readonly events: { onLoad: (isMember: boolean) => void; onChange: () => void }) {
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
      this.events.onLoad(this.me.loginId !== null);
      if (this.me.address) { void this.loadBalance(this.me.address); }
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

  /** Keeps the last amount on screen while asking again, but never shows one that could not be confirmed. */
  private async loadBalance(address: string): Promise<void> {
    const text = await fetchBalance().then((exact) => `${amount.format(Number(exact))} CGC`).catch((error) => {
      console.error(error);
      return "지금은 확인할 수 없다";
    });
    if (this.me?.address !== address) { return; }
    this.balance.textContent = text;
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

  private signedIn({ loginId, name, address, rewards, rewardsOn, openMicros }: MeResponse): HTMLElement[] {
    const rules = make("p", "", rewardsOn ? RULES : "보상 지급은 아직 준비 중이다.");
    const notice = make("p", "account-notice", NOTICE);
    const parts: HTMLElement[] = [make("p", "account-who", `${name} (아이디 ${loginId})`)];
    if (address) {
      const wallet = make("p", "account-who account-wallet", `월렛 ${short(address)}`);
      wallet.title = address;
      const list = make("ul", "reward-list");
      list.append(...rewards.map(rewardRow));
      const held = make("p", "account-balance", "보유 ");
      held.append(this.balance);
      parts.push(wallet, held);
      if (openMicros > 0) { parts.push(hint(`확정을 기다리는 보상 ${coins(openMicros)} CGC는 따로 센다. 확정되기 전에 보유량에 먼저 보일 수 있다.`)); }
      parts.push(rules, notice, list);
    } else {
      parts.push(rules, hint("월렛을 연결한 뒤에 이긴 경기부터 보상을 받는다. 연결하면 월렛만으로도 로그인할 수 있다. 서명만 하며 비용은 없다."), notice,
        ...this.walletButtons("연결", (w) => this.login(loginWithWallet(w.provider))));
    }
    return [...parts, this.nameForm(name ?? ""), this.passwordForm(address !== null), this.button("로그아웃", async () => { await logOut(); this.balance.textContent = "확인하는 중"; await this.changed(); })];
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

  private nameForm(name: string): HTMLElement {
    const details = make("details");
    const form = make("form");
    const next = field("이름", "name", "nickname");
    next.input.value = name;
    next.input.maxLength = MAX_NAME_LENGTH;
    const save = this.button("바꾸기", async () => {});
    save.type = "submit";
    save.onclick = null;
    form.onsubmit = (e) => { e.preventDefault(); void this.run(() => this.login(rename(next.input.value))); };
    form.append(next.label, next.input, save);
    details.append(make("summary", "", "이름 바꾸기"), form);
    return details;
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
      void this.run(async () => { await changePassword(current.input.value, next.input.value); await this.changed(); });
    };
    form.append(current.label, current.input, next.label, next.input, save);
    if (hasWallet) {
      form.append(hint("비밀번호를 잊었으면 새 비밀번호만 적고 월렛으로 확인한다."),
        ...this.walletButtons("으로 확인하고 바꾸기", async (w) => {
          if (!next.input.reportValidity()) { return; }
          await changePasswordWithWallet(w.provider, next.input.value);
          await this.changed();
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

  private async login(attempt: Promise<unknown>): Promise<void> { await attempt; await this.changed(); }

  private async changed(): Promise<void> {
    this.events.onChange();
    await this.refresh();
  }
}
