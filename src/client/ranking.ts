import "./ranking.css";
import type { AccountSummary, RankRow, RatingMessage, UnrankedReason } from "../shared/accounts.ts";
import { coins, type NoRewardReason, type RewardNote } from "../shared/rewards.ts";
import { fetchRanking } from "./account.ts";
import { make } from "./dom.ts";
import type { DuelConnection } from "./session.ts";

const UNRANKED: Record<UnrankedReason, string> = {
  sameAccount: "같은 계정끼리의 경기라 순위에 반영하지 않았다",
  guest: "게스트가 있어 전적과 보상에 반영하지 않았다",
  error: "서버 오류로 전적을 저장하지 못했다",
};
const NO_REWARD: Record<NoRewardReason, string> = {
  noWallet: "계정에 월렛을 연결하면 다음 승리부터 보상을 받는다",
  tooShort: "상대가 일찍 나가 보상은 없다",
  sameOpponent: "이 상대에게 받을 오늘 보상은 이미 받았다",
  dailyLimit: "오늘 받을 수 있는 보상을 모두 받았다",
  serverLimit: "오늘 서버의 보상이 모두 나갔다",
};
const describeReward = (note: RewardNote): string =>
  ("micros" in note ? `보상 ${coins(note.micros)} CGC를 보내는 중` : NO_REWARD[note.reason]);
function describeResult(result: RatingMessage): string {
  if (result.ranked) { return `${result.rating}점 (${result.delta > 0 ? "+" : ""}${result.delta})`; }
  return result.reason === "computer" ? describeReward(result.reward) : UNRANKED[result.reason];
}
const RESULT_PHASES = new Set(["roundEnd", "matchEnd"]);

const recordOf = ({ wins, losses }: { wins: number; losses: number }): string => `${wins}승 ${losses}패`;

function playerName(name: string, tag: string): HTMLElement {
  const el = make("span", "rank-name", name);
  el.append(make("small", "", `#${tag}`));
  return el;
}

function rowFor(row: RankRow): HTMLElement {
  const li = make("li", row.isMe ? "is-me" : "");
  li.append(make("b", "", String(row.rank)), playerName(row.name, row.tag),
    make("span", "rank-record", recordOf(row)), make("strong", "", String(row.rating)));
  return li;
}

function describeMe(me: AccountSummary | null): string {
  if (!me) { return "게스트는 전적이 쌓이지 않는다. 로그인하면 순위에 오른다."; }
  const record = me.rank === null ? "아직 전적 없음" : `${me.rank}위 · ${recordOf(me)}`;
  return `${me.name} #${me.tag} · ${me.rating}점 · ${record}`;
}

/** The ranking beside the menu, and the points shown when a match ends. Builds its own elements. */
export class RankingPanel {
  private readonly me = make("p", "rank-me");
  private readonly list = make("ol", "rank-list");
  private readonly points = make("p", "rank-points");

  /** `onResult` runs after a match that counts for the ranking or for rewards. */
  constructor(menu: HTMLElement, hud: HTMLElement, private readonly onResult: () => void) {
    const panel = make("section", "ranking");
    const title = make("h2", "", "순위");
    title.id = "ranking-title";
    panel.setAttribute("aria-labelledby", title.id);
    panel.append(title, this.me, this.list, make("p", "rank-note", "회원끼리 한 2인 대전만 반영한다. 경기 중에 나가면 패배로 기록한다."));
    menu.append(panel);
    this.points.hidden = true;
    this.points.setAttribute("role", "status");
    hud.append(this.points);
  }

  async refresh(): Promise<void> {
    try {
      const { top, me } = await fetchRanking();
      this.me.textContent = describeMe(me);
      this.list.replaceChildren(...top.map(rowFor));
      if (top.length === 0) { this.list.append(make("li", "rank-empty", "아직 끝난 2인 대전이 없다.")); }
    } catch (error) {
      console.error(error);
      this.me.textContent = "순위를 불러오지 못했다.";
    }
  }

  follow(room: DuelConnection): void {
    room.onMessage("rating", (result: RatingMessage) => {
      this.points.textContent = describeResult(result);
      if (result.ranked && result.reward) { this.points.append(make("small", "", describeReward(result.reward))); }
      this.points.hidden = false;
      void this.refresh();
      this.onResult();
    });
    room.onStateChange((state) => { if (!RESULT_PHASES.has(state.phase)) { this.points.hidden = true; } });
    room.onLeave(() => { this.points.hidden = true; });
  }
}
