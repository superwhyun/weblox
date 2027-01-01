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
let chainDown = true;
const fake = createHttp((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; });
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json");
    const base = `http://${req.headers.host}`;
    if (req.url === "/v1/assets") {
      res.end(JSON.stringify({ assets: [{ assetId: "common-game-credit", decimals: 6, activeDeploymentId: "d", deployments: [{ id: "d", rpcUrl: `${base}/rpc`, token: `0x${"cd".repeat(20)}` }] }] }));
      return;
    }
    if (req.url === "/rpc") {
      if (chainDown) { res.statusCode = 400; res.end("{}"); return; }
      res.end(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(body).id, result: `0x${(1_234_500_000).toString(16).padStart(64, "0")}` }));
      return;
    }
    if (req.method === "POST") { asked.push(JSON.parse(body)); }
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
  if (await page.isVisible("#name")) { await page.fill("#name", name); }
  await page.click("#join");
  await page.waitForSelector("#resume", { state: "visible" });
}
const duelOf = (page: Page) => page.evaluate(() => (window as any).__duel.room.roomId as string);
const waitPhase = (page: Page, phase: string) =>
  page.waitForFunction((p) => (window as any).__duel?.room.state.phase === p, phase, { timeout: 15_000 });

try {
  const [a, b] = [await open(true), await open(false)];
  await b.goto(BASE);
  await waitText(b, ".account", "월렛을 찾지 못했다");
  await b.screenshot({ path: `${SHOTS}wallet-1-none.png` });

  const winRound = (id: string, seat: string, rounds: [number, number]) => {
    const room = matchMaker.getLocalRoomById(id) as any;
    const mine = room.state.players.get(seat).team;
    room.match = { ...room.match, scores: mine === 0 ? rounds : [rounds[1], rounds[0]] };
    return room;
  };
  const beatBot = async (want: string) => {
    await a.click("#solo button:nth-of-type(3)");
    await waitPhase(a, "live");
    const seat = await a.evaluate(() => (window as any).__duel.room.sessionId as string);
    winRound(await duelOf(a), seat, [4, 0]).state.players.get("bot").hp = 0;
    await waitText(a, ".rank-points", want);
  };
  const goHome = async () => {
    await a.evaluate(() => document.exitPointerLock());
    await a.click("#leave");
    await a.waitForSelector("#join-form", { state: "visible" });
  };
  const WALLET_BUTTON = '.account button:has-text("MetaMask")';

  const PASSWORD = crypto.randomUUID();
  const credentials = async (page: Page, id: string, password: string) => {
    await page.fill("#account-id", id);
    await page.fill("#account-password", password);
  };
  await a.goto(BASE);
  await a.fill("#name", "철수");
  await a.click(WALLET_BUTTON);
  await waitText(a, ".account-problem", "연결되지 않은 월렛");
  check("a wallet alone does not make an account", (await text(a, ".rank-me"))!.includes("게스트"));
    await a.screenshot({ path: `${SHOTS}wallet-2-new.png` });
  await credentials(a, "Chulsoo", PASSWORD);
  await a.click('.account button:has-text("회원가입")');
  await waitText(a, ".account-who", "chulsoo");
  await waitText(a, ".rank-me", "철수");
  const tag = (await text(a, ".rank-me"))!.match(/#\w{4}/)![0];
  check("signing up makes a member", true, tag);
  check("a member is not asked for a name", await a.isHidden("#name"));
  await beatBot("월렛을 연결하면");
  check("without a wallet there is no reward", true);
  await goHome();
  check("the notice about the coin comes before the connect button", await a.evaluate(() => {
    const notice = document.querySelector(".account-notice")!;
    const connect = [...document.querySelectorAll(".account button")].find((x) => x.textContent!.includes("연결"))!;
    return notice.textContent!.includes("테스트넷") && Boolean(notice.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING);
  }));
  refuse = true;
  await a.click(WALLET_BUTTON);
  await waitText(a, ".account-problem", "취소");
  check("a refusal in the wallet is explained", true);
  await a.screenshot({ path: `${SHOTS}wallet-2-id.png` });
  refuse = false;
  await a.click(WALLET_BUTTON);
  await a.waitForSelector(".account-wallet");
  if (!isReal) {
    await waitText(a, ".account-balance", "확인할 수 없다");
    check("a balance that cannot be read is not shown as zero", !/\d/.test((await text(a, ".account-balance"))!), await text(a, ".account-balance"));
    await a.screenshot({ path: `${SHOTS}wallet-8-no-balance.png` });
    chainDown = false;
  }
  check("the wallet joined the account, and the earlier win is not paid", (await text(a, ".reward-list")) === "");

  await beatBot("보상 1 CGC를 보내는 중");
  await a.screenshot({ path: `${SHOTS}wallet-6-bot.png` });
  await goHome();
  const meet = async () => {
    await enter(a, BASE, "철수");
    await enter(b, await a.inputValue("#link"), "영희");
    await waitPhase(a, "live");
  };
  await meet();
  await b.evaluate(() => (window as any).__duel.room.leave());
  await waitText(a, ".rank-points", "게스트가 있어");
  check("a win against a guest counts for nothing", (await text(a, ".reward-list"))!.split("CGC").length === 2);
  await goHome();
  await b.goto(BASE);
  await b.fill("#name", "영희");
  await credentials(b, "영희", PASSWORD);
  await b.click('.account button:has-text("회원가입")');
  await waitText(b, ".account-who", "영희");
  await meet();
  winRound(await duelOf(a), await a.evaluate(() => (window as any).__duel.room.sessionId as string), [3, 1]);
  await b.evaluate(() => (window as any).__duel.room.leave());
  await waitText(a, ".rank-points", "보상 1 CGC를 보내는 중");
  await a.evaluate(() => { document.getElementById("menu")!.hidden = true; });
  await a.screenshot({ path: `${SHOTS}wallet-3-won.png` });
  await a.evaluate(() => { document.getElementById("menu")!.hidden = false; });
  await goHome();
  await a.waitForFunction(() => document.querySelectorAll(".reward-list .is-paid").length === 2, undefined, { timeout: 90_000 });
  check("the win against the computer and the one against a person were paid", true);
  if (!isReal) {
    check("two payments, to the wallet that signed", asked.length === 2 && asked.every((r) => r.recipient === account.address.toLowerCase() && r.amount === "1.000000"), asked);
  } else { console.log(`wallet ${account.address}`); }
  await a.goto(BASE);
  await a.waitForSelector(".account-wallet");
  await waitText(a, ".account-balance", "CGC");
  check("the balance of the wallet is shown", isReal || (await text(a, ".account-balance")) === "보유 1,234.5 CGC", await text(a, ".account-balance"));
  check("the name field stays hidden after a reload", await a.isHidden("#name"));
  await a.screenshot({ path: `${SHOTS}wallet-4-paid.png` });
  for (const width of [320, 768, 1920]) {
    await a.setViewportSize({ width, height: 900 });
    const overflow = await a.evaluate(() => { const m = document.getElementById("menu")!; return m.scrollWidth - m.clientWidth; });
    check(`no sideways overflow at ${width}px`, overflow <= 0, overflow);
    await a.locator(".account").scrollIntoViewIfNeeded();
    await a.screenshot({ path: `${SHOTS}wallet-5-${width}.png` });
  }
  await a.click('.account button:has-text("로그아웃")');
  await waitText(a, ".account", "MetaMask 로그인");
  check("signing out closes the account", !(await text(a, ".rank-me"))!.includes(tag));

  const elsewhere = await open(true);
  await elsewhere.goto(BASE);
  await elsewhere.click(WALLET_BUTTON);
  await waitText(elsewhere, ".rank-me", tag);
  check("in another browser the wallet alone opens the account with its points", (await text(elsewhere, ".rank-me"))!.includes("1016점 · 1위 · 1승 0패"), await text(elsewhere, ".rank-me"));
  check("and its name", (await text(elsewhere, ".account-who"))!.startsWith("철수"));

  await b.goto(BASE);
  await b.click('.account button:has-text("로그아웃")');
  await b.waitForSelector("#account-id");
  await credentials(b, "chulsoo", crypto.randomUUID());
  await b.click('.account button[type="submit"]');
  await waitText(b, ".account-problem", "맞지 않는다");
  await credentials(b, "chulsoo", PASSWORD);
  await b.click('.account button[type="submit"]');
  await waitText(b, ".rank-me", tag);
  check("the ID and the password open it too", true);
  await waitText(b, ".account-balance", "1,234.5 CGC");
  check("the balance shows without a wallet in the browser", true);
  await b.screenshot({ path: `${SHOTS}wallet-7-password.png` });
  await b.click('summary:has-text("이름 바꾸기")');
  await b.fill("#account-name", "새이름");
  await b.click('details[open] button[type="submit"]');
  await waitText(b, ".rank-me", "새이름");
  check("a member can change the name", true);
  await b.click('.account button:has-text("로그아웃")');
  await waitText(b, ".rank-me", "게스트");
  check("signing out makes a guest again", await b.isVisible("#name"));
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
