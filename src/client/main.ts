import "@fontsource/black-han-sans/400.css";
import "./style.css";
import "./touch.css";
import { CloseCode } from "@colyseus/sdk";
import { BOT_ID, BOT_LABELS, BOT_LEVELS } from "../shared/bots.ts";
import { describeBuild } from "../shared/build.ts";
import { isContested, newMatch, type Phase } from "../shared/match.ts";
import { ARMOR_SLOT } from "../shared/weapons.ts";
import { fetchBuild, fetchShop, fetchSkins, hasKey, identity, type Identity } from "./account.ts";
import { Controls } from "./controls.ts";
import { Game } from "./game.ts";
import { byId, Hud } from "./hud.ts";
import { LoadoutPanel } from "./loadout.ts";
import { RankingPanel } from "./ranking.ts";
import { enter, enterBotGame, forgetSeat, inviteLink, invitedRoom, resumeSeat, type DuelConnection } from "./session.ts";
import { ShopDialog } from "./shop.ts";
import { Sound } from "./sound.ts";
import { ThreeView } from "./three/ThreeView.ts";
import type { GameView } from "./view.ts";
import { AccountPanel, short } from "./login/AccountPanel.ts";

const NAME_KEY = "weblox.name";
const NO_SERVER = "서버에 연결할 수 없다.";

const canvas = byId<HTMLCanvasElement>("view");
// The signs on the map are drawn with this font, so it has to be there first.
await document.fonts.load('400 40px "Black Han Sans"', "WEBLOX12").catch(() => []);
/** The one place that picks a graphics engine. */
const view: GameView = new ThreeView(canvas);
const controls = new Controls(canvas);
const sound = new Sound();
const hud = new Hud();
const shop = new ShopDialog((arm, skin) => view.picture(arm, skin), short);
byId("join-form").after(shop.button);
const loadout = new LoadoutPanel(byId("menu"), (slot, choice, skin) => (slot === ARMOR_SLOT ? view.armorPicture(choice) : view.picture(choice, skin)));
const ranking = new RankingPanel(byId("menu"), byId("hud"), () => void accountPanel.refresh());
/** Members already have a name, so only guests are asked for one. */
const askForName = (on: boolean): void => { byId("guest-name").hidden = !on; };
askForName(!hasKey());
const accountPanel = new AccountPanel(byId("status"), () => byId<HTMLInputElement>("name").value, {
  onLoad: (me) => { askForName(me.loginId === null); shop.setWallet(me.address); void loadSkins(); },
  onChange: () => void ranking.refresh(),
});
let game: Game | null = null;

let skinRequests = 0;
/** Only the last answer counts, because the player may have signed out while an earlier one was on its way. */
async function loadSkins(): Promise<void> {
  const mine = ++skinRequests;
  const owned = await fetchSkins().catch((error) => { console.error(error); return null; });
  if (mine === skinRequests) { loadout.setSkins(owned); shop.setOwned(owned ?? {}); }
}
async function loadShop(): Promise<void> {
  shop.stock(await fetchShop().catch((error) => { console.error(error); return null; }));
}
async function loadVersion(): Promise<void> {
  byId("version").textContent = await fetchBuild().then(describeBuild).catch((error) => { console.error(error); return "버전을 확인할 수 없다"; });
}
// Someone who comes back from the shop should find the new skin without reloading the page.
document.addEventListener("visibilitychange", () => { if (!document.hidden && !game) { void loadSkins(); void loadShop(); void loadVersion(); } });

const setStatus = (text: string): void => { byId("status").textContent = text; };

function loop(now: number): void {
  requestAnimationFrame(loop);
  if (game) { game.frame(now); } else { view.drawMenu(now / 1000); }
}
requestAnimationFrame(loop);

async function play(): Promise<void> {
  sound.unlock();
  try {
    await controls.lock();
    setStatus("");
  } catch {
    // Browsers refuse a new lock for about a second after Esc.
    setStatus("마우스를 고정하지 못했다. Esc를 누른 직후라면 1초 뒤에 다시 누른다.");
  }
}

function syncMenu(room: DuelConnection): void {
  const { phase, forfeit, players } = room.state;
  byId("invite").hidden = players.size > 1;
  const rematch = byId<HTMLButtonElement>("rematch");
  rematch.hidden = phase !== "matchEnd" || forfeit;
  const voted = players.get(room.sessionId)?.rematch ?? false;
  rematch.disabled = voted;
  rematch.textContent = voted ? "상대의 응답을 기다리는 중" : "재대결";
}

/** The server applies the same rule when someone leaves. */
function leavingCostsTheMatch({ state }: DuelConnection): boolean {
  const againstBot = state.players.has(BOT_ID);
  return !againstBot && isContested({
    ...newMatch(), phase: state.phase as Phase, round: state.round, scores: [state.score0, state.score1],
  });
}

/** Leaves at once, unless that would count as a loss. Then the button asks for a second press. Returns what takes the warning back. */
function setUpLeaving(room: DuelConnection): () => void {
  const button = byId<HTMLButtonElement>("leave");
  const ask = (warned: boolean) => {
    button.classList.toggle("warn", warned);
    button.textContent = warned ? "지금 나가면 패배한다. 한 번 더 누르면 나간다" : "나가기";
  };
  ask(false);
  button.disabled = false;
  button.onclick = () => {
    if (leavingCostsTheMatch(room) && !button.classList.contains("warn")) { ask(true); return; }
    button.disabled = true;
    void room.leave();
  };
  // The warning must not outlast the situation it was about.
  room.onStateChange(() => { if (!leavingCostsTheMatch(room) && button.classList.contains("warn")) { ask(false); } });
  return () => ask(false);
}

/** Back to the first screen, ready for another game. */
function showHome(message: string): void {
  forgetSeat();
  game = null;
  loadout.onChange = () => {};
  loadout.onSkin = () => {};
  controls.onLockChange = () => {};
  controls.unlock();
  hud.show(false);
  byId("menu").hidden = false;
  byId("pause").hidden = true;
  byId("join-form").hidden = false;
  accountPanel.show(true);
  shop.show(true);
  void accountPanel.refresh();
  history.replaceState(null, "", location.pathname);
  showJoinChoices();
  setStatus(message);
  void ranking.refresh();
  // An update restarts the server, which ends every match.
  void loadVersion();
}

/** Someone with an invite link sees only the way into that room. */
function showJoinChoices(): void {
  const invited = invitedRoom() !== null;
  byId("join").textContent = invited ? "대결 입장" : "방 만들기";
  byId("solo").hidden = invited;
}

async function start(room: DuelConnection): Promise<void> {
  if (!room.state?.players?.get(room.sessionId)) {
    await new Promise<void>((resolve) => room.onStateChange.once(() => resolve()));
  }
  const self = room.state.players.get(room.sessionId);
  if (!self) { throw new Error("seat missing from room state"); }

  hud.show(true);
  game = new Game(room, self, { view, controls, hud, sound });
  if (import.meta.env.DEV) { Object.assign(window, { __duel: { room, game, controls } }); }

  byId("join-form").hidden = true;
  accountPanel.show(false);
  shop.show(false);
  byId("pause").hidden = false;
  byId<HTMLInputElement>("link").value = inviteLink(room.roomId);
  ranking.follow(room);
  room.send("loadout", loadout.loadout);
  loadout.onChange = (wanted) => room.send("loadout", wanted);
  room.send("skin", loadout.wantedSkin);
  loadout.onSkin = (wanted) => room.send("skin", wanted);
  syncMenu(room);
  room.onStateChange(() => syncMenu(room));
  const forgetWarning = setUpLeaving(room);
  controls.onLockChange = (locked) => {
    forgetWarning();
    byId("menu").hidden = locked;
    // Opening the menu pauses a game against the computer. Games between people ignore this.
    room.send("pause", !locked);
  };
  byId("rematch").onclick = () => { room.send("rematch"); void play(); };

  room.onDrop(() => setStatus("연결이 끊겨 재접속하는 중"));
  room.onReconnect(() => setStatus(""));
  room.onLeave((code) => showHome(code === CloseCode.CONSENTED ? "" : "서버와 연결이 끊겨 첫 화면으로 돌아왔다."));
}

function setUpMenu(): void {
  const name = byId<HTMLInputElement>("name");
  name.value = localStorage.getItem(NAME_KEY) ?? "";
  const form = byId<HTMLFormElement>("join-form");
  showJoinChoices();
  const attempt = async (connect: (identity: Identity) => Promise<DuelConnection>, explain: () => string): Promise<boolean> => {
    const buttons = form.querySelectorAll("button");
    buttons.forEach((b) => { b.disabled = true; });
    setStatus("");
    sound.unlock();
    try {
      localStorage.setItem(NAME_KEY, name.value);
      await start(await connect(identity(name.value)));
      void ranking.refresh();
      void accountPanel.refresh();
      return true;
    } catch (error) {
      console.error(error);
      setStatus(explain());
      return false;
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  };

  form.onsubmit = (e) => {
    e.preventDefault();
    void attempt(enter, () => {
      if (!invitedRoom()) { return NO_SERVER; }
      history.replaceState(null, "", location.pathname);
      showJoinChoices();
      return "방이 없거나 이미 두 명이 있다. 다시 누르면 새 방을 만든다.";
    });
  };
  for (const level of BOT_LEVELS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = BOT_LABELS[level];
    button.onclick = async () => {
      if (await attempt((identity) => enterBotGame(identity, level), () => NO_SERVER)) { await play(); }
    };
    byId("solo").append(button);
  }

  if (!controls.canCapture) { byId("resume").textContent = "플레이"; hud.menuKey = "메뉴 버튼을"; }
  byId("resume").onclick = () => void play();
  byId("copy").onclick = async () => {
    const link = byId<HTMLInputElement>("link");
    try {
      await navigator.clipboard.writeText(link.value);
      byId("copy").textContent = "복사됨";
    } catch {
      link.select();
      setStatus("자동 복사가 막혀 있다. 선택된 링크를 직접 복사해야 한다.");
    }
  };
  const sens = byId<HTMLInputElement>("sens");
  const showSens = () => { byId("sens-value").textContent = controls.sensitivity.toFixed(2); };
  sens.value = String(controls.sensitivity);
  sens.oninput = () => { controls.setSensitivity(Number(sens.value)); showSens(); };
  showSens();
}

setUpMenu();
void loadShop();
void loadVersion();
void ranking.refresh();
void accountPanel.refresh();
resumeSeat().then((room) => room && start(room)).catch((error) => {
  console.error(error);
  setStatus("이전 경기로 돌아가지 못했다.");
});
