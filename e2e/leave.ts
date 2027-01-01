/** Leaves a room in every situation and checks that the first screen comes back and no room stays behind. */
import { matchMaker } from "colyseus";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

process.env.WEBLOX_DB = ":memory:";
const PORT = 5194;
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

async function open(): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on("pageerror", (e) => check(`page error: ${e.message}`, false));
  return page;
}
const phase = (page: Page, want: string) =>
  page.waitForFunction((w) => (window as any).__duel?.room.state?.phase === w, want, { timeout: 15_000 });
const roomId = (page: Page) => page.evaluate(() => (window as any).__duel.room.roomId as string);
/** A disposed room no longer accepts its own invite link. */
/** Only members are scored. */
const signUp = (page: Page, id: string) => page.evaluate(async ([wanted, secret]) => {
  const answer = await fetch("/api/signup", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: wanted, password: secret }),
  });
  localStorage.setItem("weblox.account", (await answer.json()).token);
}, [id, crypto.randomUUID()]);
async function isGone(page: Page, id: string): Promise<boolean> {
  await page.waitForTimeout(300);
  return page.evaluate(async (room) => {
    const answer = await fetch(`/matchmake/joinById/${room}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    return !answer.ok;
  }, id);
}
async function isHome(page: Page): Promise<boolean> {
  await page.waitForSelector("#join", { state: "visible", timeout: 5000 });
  return await page.isHidden("#pause") && await page.isHidden("#hud") && await page.isVisible("#solo")
    && await page.textContent("#join") === "방 만들기" && new URL(page.url()).search === "" && await page.textContent("#status") === "";
}

try {
  const [a, b] = [await open(), await open()];

  // Waiting for an opponent, then a reload.
  await a.goto(BASE);
  await a.click("#join");
  await a.waitForSelector("#leave", { state: "visible" });
  await a.screenshot({ path: `${SHOTS}leave-1-waiting.png` });
  const waiting = await roomId(a);
  check("one room is open while waiting", matchMaker.stats.local.roomCount === 1, matchMaker.stats.local);
  await a.click("#leave");
  check("leaving while waiting returns to the first screen", await isHome(a));
  check("the empty room is gone", await isGone(a, waiting));
  await a.reload();
  await a.waitForTimeout(600);
  check("a reload does not go back into the room", await isHome(a));

  // Against the computer, from the same page, without a warning.
  await a.click("#solo button");
  await phase(a, "live");
  const solo = await roomId(a);
  await a.evaluate(() => document.exitPointerLock());
  await a.click("#leave");
  check("leaving a game against the computer takes one press", await isHome(a));
  check("the computer's room is gone", await isGone(a, solo));

  // A second room from the same page, then a match between people.
  await signUp(a, "first");
  await a.click("#join");
  await a.waitForSelector("#link", { state: "visible" });
  check("the weapon list is not duplicated", await a.locator("#slots li").count() === 4);
  await b.goto(await a.inputValue("#link"));
  await signUp(b, "second");
  check("an invited player sees only the way in", await b.textContent("#join") === "대결 입장" && await b.isHidden("#solo"));
  await b.click("#join");
  await phase(b, "live");
  const match = await roomId(b);
  await b.click("#leave");
  check("leaving during a match warns first", await b.isVisible("#leave.warn"), await b.textContent("#leave"));
  await b.screenshot({ path: `${SHOTS}leave-2-warning.png` });
  await b.click("#leave");
  check("a second press leaves", await isHome(b));
  await phase(a, "matchEnd");
  await a.waitForSelector(".rank-points", { state: "visible" });
  check("the match is still scored as before", await a.textContent(".rank-points") === "1016점 (+16)", await a.textContent(".rank-points"));
  await a.click("#leave");
  check("leaving after the match takes one press", await isHome(a));
  check("the match room is gone", await isGone(a, match));
  check("no rooms are left on the server", matchMaker.stats.local.roomCount === 0, matchMaker.stats.local);
} finally {
  await browser.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
