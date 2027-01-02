import { MAX_HP } from "../shared/constants.ts";
import { ammoOf, handOf, isScoped, loadoutOf, type SimState } from "../shared/player.ts";
import type { DuelState, Player } from "../shared/schema.ts";
import { ARMORS, Armor } from "../shared/armor.ts";
import { TICK_RATE } from "../shared/constants.ts";
import { Arm, GRENADE_FUSE_TICKS, HEAL_TICKS, Slot, SLOT_COUNT, WEAPONS } from "../shared/weapons.ts";

/** Screen distance per radian near the centre, as a share of the window height, for the normal field of view. */
const PIXELS_PER_RADIAN = 0.55;
/** Share of the HP at which the number turns red. */
const LOW_HP = 0.3;

export const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** Writes only when the text changes, which keeps the per-frame update cheap. */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) { el.textContent = text; }
}

const flash = (el: HTMLElement, ms: number, transform = ""): void => {
  el.animate([{ opacity: 1, transform }, { opacity: 0, transform }], { duration: ms, easing: "ease-in" });
};

function bannerFor(state: DuelState, me: Player, foe: Player | undefined, menuKey: string): [string, string] {
  const result = (win: string, lose: string): string => (state.winner === me.team ? win : lose);
  switch (state.phase) {
    case "waiting": return ["", `상대를 기다리는 중. ${menuKey} 누르면 초대 링크와 나가기가 나온다.`];
    case "countdown": return [String(state.secondsLeft), `${state.round}라운드`];
    case "roundEnd": return state.winner === -1 ? ["무승부", "점수 없이 다음 라운드로"] : [result("라운드 승리", "라운드 패배"), ""];
    case "matchEnd": return [result("승리", "패배"), state.forfeit ? "상대가 나갔다" : `${menuKey} 누르고 재대결이나 나가기를 고를 수 있다`];
    default: return ["", foe && !foe.connected ? "상대의 연결이 끊겨 재접속을 기다리는 중" : ""];
  }
}

export class Hud {
  /** What opens the menu, with its particle. */
  menuKey = "Esc를";
  private readonly slots: HTMLLIElement[];
  private readonly scope = document.createElement("div");
  private readonly timeBar = document.createElement("div");
  private readonly armor = document.createElement("small");
  private readonly replayNote = document.createElement("p");

  constructor() {
    this.scope.hidden = true;
    byId("hud").prepend(this.scope);
    this.timeBar.className = "time-bar";
    this.timeBar.append(document.createElement("i"));
    byId("hud").append(this.timeBar);
    this.armor.className = "armor";
    byId("hp").parentElement!.append(this.armor);
    this.replayNote.className = "replay-note";
    byId("hud").append(this.replayNote);
    this.slots = Array.from({ length: SLOT_COUNT }, () => {
      const li = document.createElement("li");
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
    byId("hp").parentElement!.classList.toggle("low", me.hp <= MAX_HP * LOW_HP);

    this.armor.hidden = sim.armor === Armor.NONE;
    setText(this.armor, `${ARMORS[sim.armor]?.label ?? ""} 방어구`);

    const arms = loadoutOf(sim);
    const hand = handOf(sim);
    const weapon = WEAPONS[arms[hand]!]!;
    const counted = weapon.kind !== "melee";
    const dashes = arms[hand] === Arm.KATANA;
    const uncounted = !dashes ? "∞" : sim.dashCooldown > 0 ? (sim.dashCooldown / TICK_RATE).toFixed(1) : "돌진";
    // Time left on whatever is running: a live grenade or a first-aid kit.
    const fuse = sim.cookTicks > 0 ? 1 - sim.cookTicks / GRENADE_FUSE_TICKS : 0;
    const wait = fuse > 0 ? fuse * GRENADE_FUSE_TICKS : (1 - sim.healing) * HEAL_TICKS;
    const running = fuse > 0 || sim.healing > 0;
    setText(byId("ammo"), running ? (wait / TICK_RATE).toFixed(1) : sim.reloadTicks > 0 ? "장전" : counted ? String(ammoOf(sim, hand)) : uncounted);
    setText(byId("ammo-max"), counted ? `/ ${weapon.magazine}` : dashes && !document.body.classList.contains("touching") ? "우클릭" : "");
    this.slots.forEach((li, i) => {
      setText(li, `${i + 1} ${WEAPONS[arms[i]!]!.label}`);
      li.classList.toggle("on", i === hand);
      li.classList.toggle("out", i === Slot.UTILITY && sim.utilities === 0);
    });

    this.timeBar.hidden = !running;
    this.timeBar.classList.toggle("fuse", fuse > 0);
    this.timeBar.classList.toggle("urgent", fuse > 0 && wait < TICK_RATE);
    (this.timeBar.firstChild as HTMLElement).style.transform = `scaleX(${fuse || sim.healing})`;

    const speed = Math.hypot(sim.vx, sim.vz);
    const gap = weapon.kind === "gun" ? 4 + (sim.grounded ? Math.min(speed, 7) * 0.9 : 14) : 3;
    // Wide guns show how wide. The rifle and the pistol are too precise for it to matter.
    const wide = Math.max(0, weapon.spread - 0.01) * innerHeight * PIXELS_PER_RADIAN;
    byId("crosshair").style.setProperty("--gap", `${gap + wide}px`);
    const scoped = me.alive && isScoped(sim);
    this.scope.hidden = !scoped;
    if (scoped) {
      this.scope.className = weapon.scoped ? "scope" : "sight";
      this.scope.style.setProperty("--spread", `${weapon.spread * innerHeight * PIXELS_PER_RADIAN * weapon.zoom}px`);
    }
    byId("crosshair").style.visibility = me.alive && !scoped ? "visible" : "hidden";

    const [title, detail] = bannerFor(state, me, foe, this.menuKey);
    const banner = byId("banner");
    banner.classList.toggle("on", title !== "" || detail !== "");
    if (title || detail) { setText(banner.children[0] as HTMLElement, title); setText(banner.children[1] as HTMLElement, detail); }
    setText(byId("net"), `${Math.round(rtt)} ms`);
  }

  /** Clears the screen for a replay. The weapon moves to the lower edge. */
  showReplay(on: boolean): void {
    byId("hud").classList.toggle("replaying", on);
    setText(this.replayNote, `리플레이 · ${document.body.classList.contains("touching") ? "점프 버튼" : "Space"}으로 건너뛰기`.replace("Space으로", "Space로"));
  }

  /** The weapon that decided the round, or null when there is none to show. */
  showKill(kill: { picture: string; name: string; owner: string } | null): void {
    const card = byId("kill");
    card.hidden = kill === null;
    if (!kill) { return; }
    card.querySelector("img")!.src = kill.picture;
    setText(card.querySelector("small")!, kill.owner);
    setText(card.querySelector("b")!, kill.name);
  }

  hit(head: boolean, killed: boolean): void {
    const mark = byId("hitmark");
    mark.className = `hitmark${killed ? " kill" : head ? " head" : ""}`;
    flash(mark, killed ? 500 : 220);
  }

  /** Our own first-aid kit has done its work. */
  healed(): void {
    byId("hp").animate([{ color: "#86e06a", transform: "scale(1.25)" }, { color: "#ffffff", transform: "none" }], { duration: 600, easing: "ease-out" });
  }

  /** `angle` is measured clockwise from straight ahead, in radians. */
  hurt(angle: number): void {
    flash(byId("hurt"), 380);
    flash(byId("hurt-dir"), 900, `rotate(${angle}rad)`);
  }
}
