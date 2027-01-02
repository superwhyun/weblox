/** Plays against the computer in real Chrome: start, pause, and a round of shooting and being shot. */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";

/** Keeps test matches out of the real ranking. */
process.env.WEBLOX_DB = ":memory:";
const PORT = 5197;
const SHOTS = new URL("./shots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = ""): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail === "" ? "" : JSON.stringify(detail)}`);
  if (!ok) { failed++; }
};

// The server runs in this process, so its errors show up here.
const serverErrors: string[] = [];
const { error } = console;
console.error = (...args: unknown[]) => {
  const text = args.map(String).join(" ");
  // Node 22 prints this for its built-in database. It is a notice, not an error.
  if (!text.includes("ExperimentalWarning: SQLite")) { serverErrors.push(text); }
  error(...args);
};

const vite = await createServer({ server: { port: PORT, strictPort: true }, logLevel: "warn" });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", (e) => check(`page error: ${e.message}`, false));
  const read = () => page.evaluate(() => {
    const { room } = (window as any).__duel;
    const bot = room.state.players.get("bot");
    return { phase: room.state.phase, seconds: room.state.secondsLeft, x: bot.x, z: bot.z, hp: room.state.players.get(room.sessionId).hp };
  });
  await page.goto(`http://localhost:${PORT}/`);
  await page.screenshot({ path: `${SHOTS}bot-1-menu.png` });
  await page.click("#solo button:nth-of-type(2)");
  await page.waitForFunction(() => document.pointerLockElement !== null);
  await page.waitForSelector("#menu", { state: "hidden" });
  check("one click starts the game", true);
  await page.waitForFunction(() => (window as any).__duel.room.state.phase === "live", undefined, { timeout: 8000 });

  await page.waitForTimeout(500);
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForSelector("#menu", { state: "visible" });
  await page.waitForTimeout(300);
  const before = await read();
  await page.screenshot({ path: `${SHOTS}bot-2-paused.png` });
  await page.waitForTimeout(1500);
  const after = await read();
  check("the menu pauses the game", JSON.stringify(before) === JSON.stringify(after), after);
  check("no invite link in a game against the computer", await page.isHidden("#invite"));

  await page.click("#resume");
  await page.waitForFunction(() => document.pointerLockElement !== null);
  const yaw = () => page.evaluate(() => (window as any).__duel.controls.yaw);
  const facing = await yaw();
  await page.keyboard.press("KeyQ", { delay: 200 });
  check("Q and E are for browsers that cannot capture the mouse", await yaw() === facing);
  // Shoot before the bot has seen anyone, then keep shooting while it attacks.
  const start = await read();
  await page.mouse.down();
  await page.waitForFunction(() => {
    const { room } = (window as any).__duel;
    return room.state.players.get(room.sessionId).hp < 150;
  }, undefined, { timeout: 40_000 });
  await page.screenshot({ path: `${SHOTS}bot-3-fight.png` });
  await page.waitForFunction(() => (window as any).__duel.room.state.phase === "roundEnd", undefined, { timeout: 30_000 });
  await page.mouse.up();
  const end = await read();
  check("the bot comes to the sound of shots and wins", end.hp === 0 && Math.hypot(end.x - start.x, end.z - start.z) > 5, end);
  check("no server errors", serverErrors.length === 0, serverErrors.slice(0, 2));
} finally {
  await browser.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
