/**
 * Plays a whole match between two real Chrome windows, with network delay added,
 * and checks that prediction, hits, scoring, and the rematch all work.
 * Needs Google Chrome installed. Run with `npm run test:e2e`.
 */
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

/** Keeps test matches out of the real ranking. */
process.env.WEBLOX_DB = ":memory:";
const PORT = 5199;
const BASE = `http://localhost:${PORT}/`;
const ONE_WAY_DELAY_MS = 40;
const SHOTS = new URL("./shots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const problems: string[] = [];
function check(name: string, ok: boolean, detail: unknown = ""): void {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail === "" ? "" : JSON.stringify(detail)}`);
  if (!ok) { problems.push(name); }
}

async function open(name: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  // tsx wraps inner functions in this helper, which does not exist inside the page.
  await context.addInitScript("globalThis.__name = (f) => f");
  const page = await context.newPage();
  page.on("pageerror", (e) => { console.log(`[${name}]`, e.message); problems.push(`${name}: ${e.message}`); });
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") { console.log(`[${name}]`, m.text()); } });
  await page.routeWebSocket(/localhost/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => setTimeout(() => server.send(m), ONE_WAY_DELAY_MS));
    server.onMessage((m) => setTimeout(() => ws.send(m), ONE_WAY_DELAY_MS));
  });
  return page;
}

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.fill("#name", name);
  await page.click("#join");
  await page.waitForSelector("#resume", { state: "visible" });
}

const phase = (page: Page) => page.evaluate(() => (window as any).__duel.room.state.phase as string);
const waitPhase = (page: Page, want: string, timeout = 15_000) =>
  page.waitForFunction((w) => (window as any).__duel.room.state.phase === w, want, { timeout });

/** Walks the open lane with the real movement keys. With `aim`, also tracks and shoots the opponent. */
async function runBot(page: Page, aim: boolean): Promise<void> {
  await page.evaluate((shoot) => {
    const { room, game, controls } = (window as any).__duel;
    const bot = (window as any).__bot = { maxEma: 0, samples: 0 };
    const key = (type: string, code: string) => dispatchEvent(new KeyboardEvent(type, { code }));
    let down = false;
    setInterval(() => {
      const s = game.sim;
      bot.maxEma = Math.max(bot.maxEma, game.drift.ema);
      bot.samples++;
      const live = room.state.phase === "live" && s.alive;
      if (live !== down) { key(live ? "keydown" : "keyup", "KeyW"); down = live; }
      if (!live) { controls.firing = false; return; }
      const foe = [...room.state.players.entries()].find(([id]: any) => id !== room.sessionId)?.[1] as any;
      const near = foe && Math.hypot(foe.x - s.x, foe.z - s.z) < 16 && Math.abs(s.z + 4) < 1 && Math.abs(foe.z + 4) < 1.5;
      const goal = near && shoot ? { x: game.predict.value(foe, "x"), z: game.predict.value(foe, "z") }
        : { x: Math.abs(s.z + 4) > 0.5 ? s.x : s.x > 0 === (bot as any).east ? -s.x : 0, z: -4 };
      if ((bot as any).round !== room.state.round) { (bot as any).round = room.state.round; (bot as any).east = s.x > 0; }
      controls.yaw = Math.atan2(-(goal.x - s.x), -(goal.z - s.z));
      controls.pitch = near ? -0.05 : 0;
      controls.firing = Boolean(near && shoot);
    }, 8);
  }, aim);
}

const vite = await createServer({ server: { port: PORT, strictPort: true }, logLevel: "warn" });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader", "--use-angle=metal"] });
try {
  const a = await open("A");
  const b = await open("B");
  await a.goto(BASE);
  await a.waitForTimeout(600);
  await a.screenshot({ path: `${SHOTS}1-menu.png` });
  await join(a, BASE, "철수");
  await a.screenshot({ path: `${SHOTS}2-invite.png` });
  const link = await a.inputValue("#link");
  await a.click("#resume");
  await a.waitForFunction(() => document.pointerLockElement !== null, undefined, { timeout: 5000 });
  await a.waitForSelector("#menu", { state: "hidden" });
  check("pointer lock hides the menu", true);

  // Warm-up alone: real keys and mouse.
  await a.keyboard.down("KeyA");
  await a.keyboard.press("Digit2");
  await a.waitForTimeout(400);
  await a.keyboard.down("ShiftLeft");
  await a.waitForTimeout(150);
  const slide = await a.evaluate(() => { const s = (window as any).__duel.game.sim; return { slot: s.slot, slide: s.slideTicks, z: s.z }; });
  check("keys move, slide, and switch weapons", slide.slot === 1 && slide.slide > 0 && Math.abs(slide.z) > 1, slide);
  await a.screenshot({ path: `${SHOTS}3-warmup.png` });
  await a.keyboard.up("KeyA");
  await a.keyboard.up("ShiftLeft");
  await a.mouse.down();
  await a.waitForTimeout(120);
  await a.mouse.up();
  check("a click fires one pistol shot", await a.evaluate(() => (window as any).__duel.game.sim.pistolAmmo) === 11);

  await join(b, link, "영희");
  await b.click("#resume");
  await waitPhase(a, "countdown");
  await a.waitForTimeout(300);
  await a.screenshot({ path: `${SHOTS}4-countdown.png` });
  await runBot(a, true);
  await runBot(b, false);

  await waitPhase(a, "live");
  await a.waitForFunction(() => (window as any).__duel.controls.firing, undefined, { timeout: 15_000 });
  await Promise.all([a.screenshot({ path: `${SHOTS}5-fight.png` }), b.screenshot({ path: `${SHOTS}6-fight-b.png` })]);
  await waitPhase(a, "roundEnd");
  await a.screenshot({ path: `${SHOTS}7-round.png` });

  await waitPhase(a, "matchEnd", 75_000);
  const result = await a.evaluate(() => {
    const { room, game } = (window as any).__duel;
    const s = room.state;
    return { score: [s.score0, s.score1], rounds: s.round, rtt: Math.round(room.clock.smoothedRtt()), ...(window as any).__bot, drift: game.drift };
  });
  check("the shooter wins five rounds", Math.max(...result.score) === 5, result);
  check("network delay was really in place", result.rtt >= ONE_WAY_DELAY_MS * 2, result.rtt);
  check("prediction matches the server", result.maxEma < 0.05, result.maxEma);

  for (const page of [a, b]) { await page.evaluate(() => document.exitPointerLock()); await page.waitForSelector("#rematch", { state: "visible" }); }
  await b.screenshot({ path: `${SHOTS}8-rematch.png` });
  await a.click("#rematch");
  await a.waitForTimeout(200);
  check("one vote is not enough", await phase(a) === "matchEnd");
  await b.click("#rematch");
  await waitPhase(a, "countdown");
  check("both votes restart the match", true);

  const seat = await b.evaluate(() => (window as any).__duel.room.sessionId);
  await b.reload();
  await b.waitForFunction(() => (window as any).__duel?.room.state.players.size === 2, undefined, { timeout: 8000 });
  check("a page reload takes the same seat back", await b.evaluate(() => (window as any).__duel.room.sessionId) === seat);
} finally {
  await browser.close();
  await vite.close();
}
console.log(problems.length ? `\n${problems.length} problem(s)` : "\nall good");
process.exit(problems.length ? 1 : 0);
