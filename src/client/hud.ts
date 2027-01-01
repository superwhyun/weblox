import { MAX_HP } from "../shared/constants.ts";
import { ammoOf, type SimState } from "../shared/player.ts";
import type { DuelState, Player } from "../shared/schema.ts";
import { Slot, WEAPONS } from "../shared/weapons.ts";

export const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** Writes only when the text changes, which keeps the per-frame update cheap. */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) { el.textContent = text; }
}

const flash = (el: HTMLElement, ms: number, transform = ""): void => {
  el.animate([{ opacity: 1, transform }, { opacity: 0, transform }], { duration: ms, easing: "ease-in" });
};

function bannerFor(state: DuelState, me: Player, foe: Player | undefined): [string, string] {
  const result = (win: string, lose: string): string => (state.winner === me.team ? win : lose);
  switch (state.phase) {
    case "waiting": return ["", "상대를 기다리는 중. Esc를 누르면 초대 링크와 나가기가 나온다."];
    case "countdown": return [String(state.secondsLeft), `${state.round}라운드`];
    case "roundEnd": return state.winner === -1 ? ["무승부", "점수 없이 다음 라운드로"] : [result("라운드 승리", "라운드 패배"), ""];
    case "matchEnd": return [result("승리", "패배"), state.forfeit ? "상대가 나갔다" : "Esc를 누르고 재대결이나 나가기를 고를 수 있다"];
    default: return ["", foe && !foe.connected ? "상대의 연결이 끊겨 재접속을 기다리는 중" : ""];
  }
}

export class Hud {
  private readonly slots: HTMLLIElement[];

  constructor() {
    this.slots = WEAPONS.map((w, i) => {
      const li = document.createElement("li");
      li.textContent = `${i + 1} ${w.label}`;
      byId("slots").append(li);
      return li;
    });
  }

  show(visible: boolean): void { byId("hud").hidden = !visible; }

  update(state: DuelState, me: Player, foe: Player | undefined, sim: SimState, rtt: number): void {
    setText(byId("name-me"), me.name);
    setText(byId("name-foe"), foe?.name ?? "대기 중");
    const scores = [state.score0, state.score1];
    setText(byId("score-me"), String(scores[me.team]));
    setText(byId("score-foe"), String(scores[1 - me.team]));
    setText(byId("timer"), state.phase === "live" ? String(state.secondsLeft) : "--");

    setText(byId("hp"), String(me.hp));
    byId("hp-bar").style.transform = `scaleX(${me.hp / MAX_HP})`;
    byId("hp").parentElement!.classList.toggle("low", me.hp <= 30);

    const weapon = WEAPONS[sim.slot]!;
    const counted = weapon.kind !== "melee";
    setText(byId("ammo"), sim.reloadTicks > 0 ? "장전" : counted ? String(ammoOf(sim, sim.slot)) : "∞");
    setText(byId("ammo-max"), counted ? `/ ${weapon.magazine}` : "");
    this.slots.forEach((li, i) => {
      li.classList.toggle("on", i === sim.slot);
      li.classList.toggle("out", i === Slot.GRENADE && sim.grenades === 0);
    });

    const speed = Math.hypot(sim.vx, sim.vz);
    const gap = weapon.kind === "gun" ? 4 + (sim.grounded ? Math.min(speed, 7) * 0.9 : 14) : 3;
    byId("crosshair").style.setProperty("--gap", `${gap}px`);
    byId("crosshair").style.visibility = me.alive ? "visible" : "hidden";

    const [title, detail] = bannerFor(state, me, foe);
    const banner = byId("banner");
    banner.classList.toggle("on", title !== "" || detail !== "");
    if (title || detail) { setText(banner.children[0] as HTMLElement, title); setText(banner.children[1] as HTMLElement, detail); }
    setText(byId("net"), `${Math.round(rtt)} ms`);
  }

  hit(head: boolean, killed: boolean): void {
    const mark = byId("hitmark");
    mark.className = `hitmark${killed ? " kill" : head ? " head" : ""}`;
    flash(mark, killed ? 500 : 220);
  }

  /** `angle` is measured clockwise from straight ahead, in radians. */
  hurt(angle: number): void {
    flash(byId("hurt"), 380);
    flash(byId("hurt-dir"), 900, `rotate(${angle}rad)`);
  }
}
