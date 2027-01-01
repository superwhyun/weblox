/** Carries every new weapon in real Chrome, fires each one at another window, and checks what comes of it. */
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import { Armor } from "../src/shared/armor.ts";
import { MAX_HP } from "../src/shared/constants.ts";
import { Arm, WEAPONS } from "../src/shared/weapons.ts";

process.env.WEBLOX_DB = ":memory:";
const PORT = 5203;
const BASE = `http://localhost:${PORT}/`;
const SHOTS = new URL("./shots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = ""): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail === "" ? "" : JSON.stringify(detail)}`);
  if (!ok) { failed++; }
};

const vite = await createServer({ server: { port: PORT, strictPort: true }, logLevel: "warn" });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal"] });

async function open(name: string, url: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on("pageerror", (e) => check(`${name}: ${e.message}`, false));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") { console.log(`[${name}]`, m.text()); } });
  await page.goto(url);
  await page.fill("#name", name);
  return page;
}
async function enter(page: Page): Promise<void> {
  await page.click("#join");
  await page.waitForSelector("#resume", { state: "visible" });
  await page.click("#resume");
  await page.waitForFunction(() => document.pointerLockElement !== null);
}
const shoot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}arsenal-${name}.png` });
const sim = (page: Page) => page.evaluate(() => { const { game } = (window as any).__duel; return { ...game.sim, drift: game.drift.ema }; });
const { matchMaker } = await vite.ssrLoadModule("colyseus") as any;

try {
  const a = await open("A", BASE);
  await a.waitForTimeout(500);
  await shoot(a, "menu");
  await a.setViewportSize({ width: 1440, height: 900 });
  await shoot(a, "menu-wide");
  await a.setViewportSize({ width: 390, height: 844 });
  await a.evaluate(() => document.querySelector(".loadout")!.scrollIntoView());
  await shoot(a, "menu-narrow");
  await a.setViewportSize({ width: 1280, height: 720 });
  await a.evaluate(() => document.querySelector("#menu")!.scrollTo(0, 0));
  for (const label of ["산탄총", "기관단총", "망치", "연막탄"]) { await a.click(`.loadout label:has-text("${label}")`); }
  await enter(a);
  await a.waitForFunction((arm) => (window as any).__duel.game.sim.primary === arm, Arm.SHOTGUN);
  check("the menu choice reaches the match", true);
  const link = await a.inputValue("#link");

  const b = await open("B", link);
  await enter(b);
  const room = matchMaker?.getLocalRoomById?.(new URL(link).searchParams.get("room"));
  check("the test can reach the room", Boolean(room));
  const [idA, idB] = [room.clients[0].sessionId, room.clients[1].sessionId];
  await a.waitForFunction(() => (window as any).__duel.room.state.phase === "live", undefined, { timeout: 8000 });
  /** Gives both players the weapon and puts them on open ground, `gap` metres apart. */
  const stage = async (arm: number, gap: number) => {
    for (const id of [idA, idB]) { room.chooseLoadout(id, [0, 1, 2, 3].map((slot) => (WEAPONS[arm]!.slot === slot ? arm : slot))); }
    room.setMatch({ ...room.match, phase: "live", ticksLeft: 60 * 90, winner: -1 });
    for (const [id, z] of [[idA, gap / 2], [idB, -gap / 2]] as const) {
      const p = room.state.players.get(id);
      room.respawn(id, p);
      p.assign({ x: -19, y: 0, z });
    }
    for (const page of [a, b]) {
      await page.keyboard.press(`Digit${WEAPONS[arm]!.slot + 1}`);
    }
    await a.evaluate(() => { const c = (window as any).__duel.controls; c.yaw = 0; c.pitch = -0.06; });
    await b.evaluate(() => { const c = (window as any).__duel.controls; c.yaw = Math.PI; c.pitch = -0.06; });
    await a.waitForTimeout(700);
  };
  const hpOf = (id: string) => room.state.players.get(id).hp as number;

  for (const [name, arm, gap] of [["shotgun", Arm.SHOTGUN, 4], ["sniper", Arm.SNIPER, 8], ["launcher", Arm.LAUNCHER, 8], ["smg", Arm.SMG, 5], ["hammer", Arm.HAMMER, 2.6], ["rifle", Arm.RIFLE, 8], ["pistol", Arm.PISTOL, 8], ["katana", Arm.KATANA, 5.5]] as const) {
    await stage(arm, gap);
    await shoot(a, `${name}-1-held`);
    if (WEAPONS[arm]!.zoom > 1) {
      await a.mouse.down({ button: "right" });
      await a.waitForTimeout(450);
      await shoot(a, `${name}-2-aim`);
      check("the sight is up", await a.isVisible(WEAPONS[arm]!.scoped ? ".scope" : ".sight"));
    }
    if (arm === Arm.KATANA) {
      const from = (await sim(a)).z;
      await a.mouse.down({ button: "right" });
      await a.waitForTimeout(90);
      await shoot(a, "katana-2-dash");
      await a.waitForTimeout(200);
      const to = (await sim(a)).z;
      check("the dash carries the player forward", from - to > 2.5, from - to);
    }
    await a.mouse.down();
    await a.waitForTimeout(arm === Arm.LAUNCHER ? 130 : 60);
    await shoot(a, `${name}-3-fire`);
    await a.waitForTimeout(250);
    await a.mouse.up();
    await a.mouse.up({ button: "right" });
    await shoot(a, `${name}-4-after`);
    await a.waitForTimeout(350);
    check(`${WEAPONS[arm]!.label} hurts at ${gap} m`, hpOf(idB) < MAX_HP, hpOf(idB));
    check("prediction matches the server", (await sim(a)).drift < 0.05);
  }

  // How each weapon looks in the hands of the opponent, seen from the front left.
  for (const arm of [Arm.SHOTGUN, Arm.SNIPER, Arm.LAUNCHER, Arm.SMG, Arm.HAMMER, Arm.KATANA, Arm.SMOKE]) {
    await stage(arm, 3);
    await b.evaluate(() => { (window as any).__duel.controls.yaw = Math.PI * 0.62; });
    await a.waitForTimeout(250);
    await shoot(a, `opponent-${arm}`);
  }

  for (const armor of [Armor.LIGHT, Armor.HEAVY]) {
    await stage(Arm.RIFLE, 3);
    room.state.players.get(idB).armor = armor;
    await b.evaluate(() => { (window as any).__duel.controls.yaw = Math.PI * 0.8; });
    await a.waitForTimeout(250);
    await shoot(a, `armor-${armor}`);
  }

  await stage(Arm.RIFLE, 2.4);
  await a.keyboard.press("KeyF");
  await a.waitForTimeout(40);
  await shoot(a, "quick-melee");
  await a.waitForTimeout(700);
  check("F stabs and gives the rifle back", hpOf(idB) === MAX_HP - 40 && (await sim(a)).quick === 0, hpOf(idB));
  // A dash up with the rifle in hand: F and the right button together.
  await stage(Arm.KATANA, 9);
  await a.keyboard.press("Digit1");
  await a.evaluate(() => { (window as any).__duel.controls.pitch = 0.9; });
  await a.waitForTimeout(500);
  await a.keyboard.down("KeyF");
  await a.mouse.down({ button: "right" });
  await a.waitForTimeout(170);
  const risen = (await sim(a)).y;
  await shoot(a, "dash-up");
  await a.mouse.up({ button: "right" });
  await a.keyboard.up("KeyF");
  check("F and a right click dash upwards", risen > 2, risen);
  await a.waitForTimeout(900);
  check("prediction matches the server", (await sim(a)).drift < 0.05);

  for (const [side, yaw, left] of [["front", Math.PI, MAX_HP - 40], ["back", 0, 0]] as const) {
    await stage(Arm.KNIFE, 2.4);
    await b.evaluate((y) => { (window as any).__duel.controls.yaw = y; }, yaw);
    await a.waitForTimeout(400);
    await a.mouse.down({ button: "right" });
    await a.waitForTimeout(40);
    await a.mouse.up({ button: "right" });
    await shoot(a, `stab-${side}`);
    await a.waitForTimeout(300);
    check(`a stab from the ${side} leaves ${left} HP`, hpOf(idB) === left, hpOf(idB));
  }

  await stage(Arm.RIFLE, 9);
  await a.keyboard.down("KeyG");
  await a.waitForTimeout(1900);
  await shoot(a, "quick-grenade-held");
  check("G starts the fuse", (await sim(a)).cookTicks > 90, (await sim(a)).cookTicks);
  await a.keyboard.up("KeyG");
  await a.waitForFunction(() => (window as any).__duel.room.state.grenades.size === 1, undefined, { timeout: 1000 });
  const released = Date.now();
  await a.waitForFunction(() => (window as any).__duel.room.state.grenades.size === 0, undefined, { timeout: 3000 });
  check("it goes off with what is left of three seconds", Date.now() - released < 1400, Date.now() - released);
  check("prediction matches the server", (await sim(a)).drift < 0.05);

  await stage(Arm.MEDKIT, 9);
  await shoot(a, "medkit-1-held");
  room.state.players.get(idA).assign({ hp: 45, hurt: true, armor: Armor.HEAVY });
  await a.waitForTimeout(200);
  await a.mouse.down();
  await a.waitForTimeout(60);
  await a.mouse.up();
  await a.waitForTimeout(1100);
  await shoot(a, "medkit-2-healing");
  await a.waitForFunction(() => { const { room } = (window as any).__duel; return room.state.players.get(room.sessionId).hp === 85; }, undefined, { timeout: 4000 });
  check("the first-aid kit heals", true);
  check("prediction matches the server", (await sim(a)).drift < 0.05);

  await stage(Arm.SMOKE, 9);
  await a.evaluate(() => { (window as any).__duel.controls.pitch = -0.35; });
  await shoot(a, "smoke-1-held");
  await a.mouse.down();
  await a.waitForTimeout(50);
  await a.mouse.up();
  await a.waitForFunction(() => (window as any).__duel.room.state.smokes.size === 1, undefined, { timeout: 4000 });
  await a.evaluate(() => { (window as any).__duel.controls.pitch = -0.02; });
  await a.waitForTimeout(700);
  await shoot(a, "smoke-2-outside");
  const cloud = [...room.state.smokes.values()][0];
  room.state.players.get(idA).assign({ x: cloud.x, z: cloud.z });
  await a.waitForTimeout(500);
  await shoot(a, "smoke-3-inside");
  check("smoke hurts nobody", hpOf(idA) === MAX_HP && hpOf(idB) === MAX_HP);
  await a.waitForFunction(() => (window as any).__duel.room.state.smokes.size === 0, undefined, { timeout: 9000 });
  check("smoke clears", true);
} finally {
  await browser.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
