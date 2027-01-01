import "./ranking.css";
import type { AccountSummary, RankRow, RatingMessage, UnrankedReason } from "../shared/accounts.ts";
import { fetchRanking } from "./account.ts";
import type { DuelConnection } from "./session.ts";

const UNRANKED: Record<UnrankedReason, string> = {
  sameAccount: "같은 계정끼리의 경기라 순위에 반영하지 않았다",
  guest: "계정이 없는 사람이 있어 순위에 반영하지 않았다",
  error: "서버 오류로 전적을 저장하지 못했다",
};
const RESULT_PHASES = new Set(["roundEnd", "matchEnd"]);

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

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
  if (!me) { return "이름을 정하고 시작하면 이 브라우저에 계정이 저장된다."; }
  const record = me.rank === null ? "아직 전적 없음" : `${me.rank}위 · ${recordOf(me)}`;
  return `${me.name} #${me.tag} · ${me.rating}점 · ${record}`;
}

/** The ranking beside the menu, and the points shown when a match ends. Builds its own elements. */
export class RankingPanel {
  private readonly me = make("p", "rank-me");
  private readonly list = make("ol", "rank-list");
  private readonly points = make("p", "rank-points");

  constructor(menu: HTMLElement, hud: HTMLElement) {
    const panel = make("section", "ranking");
    const title = make("h2", "", "순위");
    title.id = "ranking-title";
    panel.setAttribute("aria-labelledby", title.id);
    panel.append(title, this.me, this.list, make("p", "rank-note", "2인 대전만 반영한다. 경기 중에 나가면 패배로 기록한다."));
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
      this.points.textContent = result.ranked
        ? `${result.rating}점 (${result.delta > 0 ? "+" : ""}${result.delta})`
        : UNRANKED[result.reason];
      this.points.hidden = false;
      void this.refresh();
    });
    room.onStateChange((state) => { if (!RESULT_PHASES.has(state.phase)) { this.points.hidden = true; } });
    room.onLeave(() => { this.points.hidden = true; });
  }
}
