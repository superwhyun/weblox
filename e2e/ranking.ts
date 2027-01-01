/** Two people with separate browser accounts play, one leaves, and the ranking changes. Needs Google Chrome. */
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

/** Keeps test matches out of the real ranking. */
process.env.WEBLOX_DB = ":memory:";
const PORT = 5196;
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
async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  if (await page.isVisible("#name")) { await page.fill("#name", name); }
  await page.click("#join");
  await page.waitForSelector("#resume", { state: "visible" });
}
async function signUp(page: Page, url: string, id: string, name: string): Promise<void> {
  await page.goto(url);
  await page.fill("#name", name);
  await page.fill("#account-id", id);
  await page.fill("#account-password", crypto.randomUUID());
  await page.click('.account button:has-text("회원가입")');
  await page.waitForSelector(".account-who");
}
const waitPhase = (page: Page, want: string) =>
  page.waitForFunction((w) => (window as any).__duel.room.state.phase === w, want, { timeout: 15_000 });
const leave = (page: Page) => page.evaluate(() => (window as any).__duel.room.leave());

try {
  const [a, b] = [await open(), await open()];
  await a.goto(BASE);
  await a.waitForSelector(".rank-empty");
  await a.screenshot({ path: `${SHOTS}ranking-1-empty.png` });
  await signUp(a, BASE, "chulsoo", "철수");
  await join(a, BASE, "철수");
  const link = await a.inputValue("#link");
  await signUp(b, BASE, "younghee", "<b>영희</b>");
  await join(b, link, "<b>영희</b>");
  await waitPhase(a, "live");
  await leave(b);
  await a.waitForSelector(".rank-points", { state: "visible" });
  check("the player who stayed sees the points", (await a.textContent(".rank-points")) === "1016점 (+16)");
  await a.evaluate(() => { document.getElementById("menu")!.hidden = true; });
  await a.screenshot({ path: `${SHOTS}ranking-2-points.png` });
  await a.evaluate(() => { document.getElementById("menu")!.hidden = false; });
  await a.waitForSelector(".rank-list .is-me");
  await a.screenshot({ path: `${SHOTS}ranking-3-pause.png` });

  await b.goto(BASE);
  await b.waitForSelector(".rank-list .is-me");
  const rows = await b.$$eval(".rank-list li", (items) => items.map((li) => li.textContent));
  check("both players are listed in order", rows.length === 2 && rows[0]!.includes("철수") && rows[1]!.includes("984"), rows);
  check("a nickname is shown as text, not HTML", rows[1]!.includes("<b>영희</b>"), rows[1]);
  check("the account survives a reload", (await b.textContent(".rank-me"))!.includes("2위 · 0승 1패"), await b.textContent(".rank-me"));
  await b.screenshot({ path: `${SHOTS}ranking-4-menu.png` });
  for (const [width, height] of [[320, 640], [768, 1024], [1920, 1080]] as const) {
    await b.setViewportSize({ width, height });
    const overflow = await b.evaluate(() => { const m = document.getElementById("menu")!; return m.scrollWidth - m.clientWidth; });
    check(`no sideways overflow at ${width}px`, overflow <= 0, overflow);
    await b.screenshot({ path: `${SHOTS}ranking-5-${width}.png` });
  }

  await waitPhase(a, "waiting");
  const sameBrowser = await a.context().newPage();
  await join(sameBrowser, link, "철수");
  await waitPhase(a, "live");
  await leave(sameBrowser);
  await a.waitForSelector(".rank-points", { state: "visible" });
  check("two tabs of one browser are not ranked", (await a.textContent(".rank-points"))!.includes("같은 계정"));
} finally {
  await browser.close();
  await vite.close();
}
console.log(failed ? `\n${failed} problem(s)` : "\nall good");
process.exit(failed ? 1 : 0);
