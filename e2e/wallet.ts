/**
 * Two people play in Chrome, one of them with a wallet, and the winner is paid. The wallet is a stand-in that
 * signs with a throwaway key. Without METANOMIC_* variables, a stand-in for the reward server is used too.
 */
import { createServer as createHttp } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { matchMaker } from "colyseus";
import { chromium, type Page } from "playwright-core";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createServer } from "vite";

const PORT = 5192;
const BASE = `http://localhost:${PORT}/`;
const SHOTS = new URL("./shots/", import.meta.url).pathname;
const data = mkdtempSync(join(tmpdir(), "weblox-e2e-"));
mkdirSync(SHOTS, { recursive: true });
process.env.WEBLOX_DB = join(data, "db.sqlite");
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = ""): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail === "" ? "" : JSON.stringify(detail)}`);
  if (!ok) { failed++; }
};

const asked: { recipient: string; amount: string }[] = [];
const fake = createHttp((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; });
  req.on("end", () => {
    if (req.method === "POST") { asked.push(JSON.parse(body)); }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(req.method === "POST" ? { rewardId: "r1", operationId: "o1", status: "QUEUED" } : { operationId: "o1", status: "FINALIZED", error: null }));
  });
});
const isReal = Boolean(process.env.METANOMIC_GAME_KEY);
if (!isReal) {
  await new Promise<void>((done) => fake.listen(0, done));
  Object.assign(process.env, {
    METANOMIC_API_URL: `http://localhost:${(fake.address() as AddressInfo).port}/v1`, METANOMIC_GAME_ID: "game-test", METANOMIC_GAME_KEY: "test",
  });
}

const vite = await createServer({ server: { port: PORT, strictPort: true }, logLevel: "warn" });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal"] });
const account = privateKeyToAccount(generatePrivateKey());
let refuse = false;

async function open(withWallet: boolean): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (e) => check(`page error: ${e.message}`, false));
  if (!withWallet) { return page; }
  await page.exposeFunction("testWallet", async (method: string, params: string[] = []) => {
    if (method === "eth_requestAccounts") { return { value: [account.address] }; }
    if (method !== "personal_sign" || refuse) { return { code: 4001 }; }
    return { value: await account.signMessage({ message: { raw: params[0] as `0x${string}` } }) };
  });
  // Text, because the compiler adds helpers to functions that do not exist in the page.
  await page.addInitScript(`{
    const provider = { request: async ({ method, params }) => {
      const { value, code } = await window.testWallet(method, params);
      if (code) { throw Object.assign(new Error("refused"), { code }); }
      return value;
    } };
    window.addEventListener("eip6963:requestProvider", () => window.dispatchEvent(
      new CustomEvent("eip6963:announceProvider", { detail: { info: { name: "MetaMask" }, provider } })));
  }`);
  return page;
}
const text = (page: Page, selector: string) => page.textContent(selector);
const waitText = (page: Page, selector: string, want: string, timeout = 10_000) =>
  page.waitForFunction(([s, w]) => document.querySelector(s!)?.textContent?.includes(w!), [selector, want], { timeout });
async function enter(page: Page, url: string, name: string): Promise<void> {
  if (page.url() !== url) { await page.goto(url); }
  await page.fill("#name", name);
  await page.click("#join");
  await page.waitForSelector("#resume", { state: "visible" });
}
const duelOf = (page: Page) => page.evaluate(() => (window as any).__duel.room.roomId as string);
const waitPhase = (page: Page, phase: string) =>
  page.waitForFunction((p) => (window as any).__duel?.room.state.phase === p, phase, { timeout: 15_000 });

try {
  const [a, b] = [await open(true), await open(false)];
  await b.goto(BASE);
  await waitText(b, ".wallet", "월렛을 찾지 못했다");
  await b.screenshot({ path: `${SHOTS}wallet-1-none.png` });

  // A nickname account first, so that the wallet has something to join.
  await a.goto(BASE);
  await enter(a, BASE, "철수");
  await a.click("#leave");
  await a.waitForSelector("#join-form", { state: "visible" });
  const tag = (await text(a, ".rank-me"))!.match(/#\w{4}/)![0];
  refuse = true;
  await a.click(".wallet button");
  await waitText(a, ".wallet-problem", "취소");
  check("a refusal in the wallet is explained", true);
  await a.screenshot({ path: `${SHOTS}wallet-2-refused.png` });
  refuse = false;
  await a.click(".wallet button");
  await a.waitForSelector(".wallet-who");
  await waitText(a, ".rank-me", tag);
  check("the wallet joined the nickname account", (await text(a, ".rank-me"))!.includes(tag), tag);

  await enter(a, BASE, "철수");
  await enter(b, await a.inputValue("#link"), "영희");
  await waitPhase(a, "live");
  const room = matchMaker.getLocalRoomById(await duelOf(a)) as any;
  room.match = { ...room.match, scores: [3, 1] };
  await b.evaluate(() => (window as any).__duel.room.leave());
  await waitText(a, ".rank-points", "보상 1 CGC");
  await a.evaluate(() => { document.getElementById("menu")!.hidden = true; });
  await a.screenshot({ path: `${SHOTS}wallet-3-won.png` });
  await a.evaluate(() => { document.getElementById("menu")!.hidden = false; });
  await waitText(a, ".wallet-list", "1 CGC");
  await waitText(a, ".wallet-list", "지급 완료", 90_000);
  check("the winner was paid", true);
  if (!isReal) {
    check("one payment, to the wallet that signed", asked.length === 1 && asked[0]!.recipient === account.address.toLowerCase() && asked[0]!.amount === "1.000000", asked);
  } else { console.log(`wallet ${account.address}`); }
  await a.goto(BASE);
  await a.waitForSelector(".wallet-who");
  await a.screenshot({ path: `${SHOTS}wallet-4-paid.png` });
  for (const width of [320, 768, 1920]) {
    await a.setViewportSize({ width, height: 900 });
    const overflow = await a.evaluate(() => { const m = document.getElementById("menu")!; return m.scrollWidth - m.clientWidth; });
    check(`no sideways overflow at ${width}px`, overflow <= 0, overflow);
    await a.locator(".wallet").scrollIntoViewIfNeeded();
    await a.screenshot({ path: `${SHOTS}wallet-5-${width}.png` });
  }
  await a.setViewportSize({ width: 1280, height: 900 });
  await a.click("#solo button:nth-of-type(3)");
  await waitPhase(a, "live");
  const botRoom = matchMaker.getLocalRoomById(await duelOf(a)) as any;
  botRoom.match = { ...botRoom.match, scores: botRoom.state.players.get("bot").team === 0 ? [0, 4] : [4, 0] };
  botRoom.state.players.get("bot").hp = 0;
  await waitText(a, ".rank-points", "보상 1 CGC");
  await a.screenshot({ path: `${SHOTS}wallet-6-bot.png` });
  check("beating the hard computer opponent earns a reward", true);
  await a.evaluate(() => document.exitPointerLock());
  await a.click("#leave");
  await a.waitForSelector("#join-form", { state: "visible" });
  check("and changes no points", (await text(a, ".rank-me"))!.includes("1016점 · 1위 · 1승 0패"), await text(a, ".rank-me"));
  await a.click(".wallet button");
  await waitText(a, ".wallet", "MetaMask 로그인");
  check("signing out closes the account", !(await text(a, ".rank-me"))!.includes(tag));
  await a.click(".wallet button");
  await waitText(a, ".rank-me", tag);
  check("signing in again brings back the account and its points", (await text(a, ".rank-me"))!.includes("1016점"), await text(a, ".rank-me"));
} catch (error) {
  check(`stopped: ${error}`, false);
} finally {
  await browser.close();
  await vite.close();
  fake.close();
  rmSync(data, { recursive: true });
}
console.log(failed ? `\n${failed} problem(s)` : "\nall good");
process.exit(failed ? 1 : 0);
