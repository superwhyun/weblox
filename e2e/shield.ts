/** Holds a shield against another window in real Chrome, lets it break, and shoots past it from the side. */
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import { MAX_HP } from "../src/shared/constants.ts";
import { Arm, Slot } from "../src/shared/weapons.ts";

process.env.WEBLOX_DB = ":memory:";
const PORT = 5213;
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
const browser = await chromium.launch({ channel: "chrome", args: [process.platform === "darwin" ? "--use-angle=metal" : "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

async function open(name: string, url: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  page.on("pageerror", (e) => check(`${name}: ${e.message}`, false));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") { console.log(`[${name}]`, m.text()); } });
  await page.goto(url, { timeout: 90_000 });
  await page.fill("#name", name);
  return page;
}
async function enter(page: Page): Promise<void> {
  await page.click("#join");
  await page.waitForSelector("#resume", { state: "visible" });
  await page.click("#resume");
  await page.waitForFunction(() => document.pointerLockElement !== null);
}
const shoot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}shield-${name}.png` });
const sim = (page: Page) => page.evaluate(() => { const { game } = (window as any).__duel; return { ...game.sim, drift: game.drift.ema }; });
const { matchMaker } = await vite.ssrLoadModule("colyseus") as any;

try {
  const a = await open("A", BASE);
  await a.waitForTimeout(500);
  await a.click('.loadout label:has-text("방패")');
  await shoot(a, "menu");
  await enter(a);
  await a.waitForFunction((arm) => (window as any).__duel.game.sim.secondary === arm, Arm.SHIELD);
  const link = await a.inputValue("#link");
  const b = await open("B", link);
  await enter(b);
  const room = matchMaker.getLocalRoomById(new URL(link).searchParams.get("room"));
  const [idA, idB] = [room.clients[0].sessionId, room.clients[1].sessionId];
  const [pa, pb] = [idA, idB].map((id) => room.state.players.get(id));
  await a.waitForFunction(() => (window as any).__duel.room.state.phase === "live", undefined, { timeout: 20000 });
  const stage = async (gap: number, yawA = 0) => {
    room.chooseLoadout(idA, [Arm.RIFLE, Arm.SHIELD, Arm.KNIFE, Arm.GRENADE]);
    room.setMatch({ ...room.match, phase: "live", ticksLeft: 60 * 90, winner: -1 });
    room.respawn(idA, pa);
    room.respawn(idB, pb);
    pa.assign({ x: -19, y: 0, z: gap / 2 });
    pb.assign({ x: -19, y: 0, z: -gap / 2 });
    await a.evaluate((y) => { const c = (window as any).__duel.controls; c.yaw = y; c.pitch = -0.03; }, yawA);
    await b.evaluate(() => { const c = (window as any).__duel.controls; c.yaw = Math.PI; c.pitch = -0.1; });
    await a.keyboard.press("Digit2");
    await a.waitForTimeout(900);
  };
  const burst = async (until: () => boolean) => {
    await b.mouse.down();
    for (let i = 0; i < 250 && !until(); i++) { await b.waitForTimeout(20); }
    await b.mouse.up();
  };

  await stage(4);
  await shoot(a, "1-held");
  await shoot(b, "2-opponent-front");
  await burst(() => pa.secondaryAmmo < 100);
  await shoot(b, "3-opponent-hit");
  await shoot(a, "4-hit");
  check("the shield takes the hits", pa.hp === MAX_HP && pa.secondaryAmmo < 120, [pa.hp, pa.secondaryAmmo]);
  pa.secondaryAmmo = 30;
  await burst(() => pa.secondaryAmmo === 0);
  await a.waitForFunction((slot) => (window as any).__duel.game.sim.slot === slot, Slot.PRIMARY, { timeout: 8000 });
  check("once it breaks, the rifle comes out", pa.secondaryAmmo === 0);
  await shoot(a, "5-broken");
  check("prediction matches the server", (await sim(a)).drift < 0.05);

  await stage(4, Math.PI / 2);
  await shoot(b, "6-opponent-side");
  await burst(() => pa.hp < MAX_HP);
  check("a shot from the side goes past it", pa.hp < MAX_HP && pa.secondaryAmmo === 120, [pa.hp, pa.secondaryAmmo]);

  await stage(4);
  const from = pa.z;
  await a.keyboard.down("KeyS");
  await a.keyboard.down("ShiftLeft");
  await a.waitForTimeout(500);
  await shoot(b, "7-opponent-crouched");
  await a.keyboard.up("ShiftLeft");
  await a.waitForTimeout(500);
  await a.keyboard.up("KeyS");
  check("walks back behind it", pa.z > from + 1 && pa.slideTicks === 0, pa.z - from);
  check("prediction matches the server", (await sim(a)).drift < 0.05);

  await stage(4);
  await a.keyboard.press("KeyF");
  await a.waitForFunction((slot) => (window as any).__duel.game.sim.quick === slot, Slot.MELEE, { timeout: 5000 });
  await a.waitForFunction(() => { const s = (window as any).__duel.game.sim; return s.quick === 0 && s.cooldown === 0; }, undefined, { timeout: 8000 });
  check("F strikes and gives the shield back", (await sim(a)).slot === Slot.SECONDARY);
  await stage(4);
  pa.cooldown = 200;
  await a.waitForTimeout(400);
  await shoot(b, "8-opponent-lowered");
  await shoot(a, "9-lowered");
} finally {
  await browser.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
