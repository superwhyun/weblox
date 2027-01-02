/** Two people play in Chrome, one of them with skin NFTs in the wallet. The server that lists the NFTs is a stand-in. */
import { createServer as createHttp } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createServer } from "vite";
import { Arm } from "../src/shared/weapons.ts";

const PORT = 5204;
const BASE = `http://localhost:${PORT}/`;
const SHOTS = new URL("./shots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const GAME = "game-test";
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = ""): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail === "" ? "" : JSON.stringify(detail)}`);
  if (!ok) { failed++; }
};

const nft = (weapon: string, skin: string) => ({ gameId: GAME, itemType: "cosmetic", balance: "1", attributes: { weapon, skin } });
let nfts: object[] | null = [nft("all", "gold"), nft("rifle", "lava"), nft("katana", "ice")];
const fake = createHttp((req, res) => {
  if (!req.url!.includes("/nfts") || !nfts) { res.statusCode = 500; res.end("{}"); return; }
  const sale = (skin: string, salePriceCgc: string) => ({ ...nft("all", skin), salePriceCgc, remainingSupply: null });
  res.end(JSON.stringify({ nfts: req.url!.startsWith("/v1/nfts") ? [sale("gold", "20.000000"), sale("lava", "10.000000"), sale("ice", "5.000000")] : nfts }));
});
await new Promise<void>((done) => fake.listen(0, done));
Object.assign(process.env, {
  WEBLOX_DB: ":memory:", METANOMIC_GAME_ID: GAME, METANOMIC_GAME_KEY: "test", METANOMIC_API_URL: `http://localhost:${(fake.address() as AddressInfo).port}/v1`,
});

const vite = await createServer({ server: { port: PORT, strictPort: true }, logLevel: "error" });
await vite.listen();
const isMac = process.platform === "darwin";
const browser = await chromium.launch({ channel: "chrome", args: isMac ? ["--use-angle=metal"] : ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const { matchMaker } = await vite.ssrLoadModule("colyseus") as any;

async function open(): Promise<Page> {
  const page = await (await browser.newContext({ viewport: isMac ? { width: 1280, height: 720 } : { width: 960, height: 540 } })).newPage();
  page.setDefaultTimeout(25_000);
  // Without a graphics card two windows would starve each other, so they draw less often.
  if (!isMac) { await page.addInitScript("window.requestAnimationFrame = (draw) => setTimeout(() => draw(performance.now()), 400);"); }
  page.on("pageerror", (e) => check(`page error: ${e.message}`, false));
  page.on("console", (m) => { if (/shader|webgl.*error/i.test(m.text()) && m.type() === "error") { check(`shader: ${m.text().slice(0, 300)}`, false); } });
  return page;
}
const skins = (page: Page) => page.locator(".loadout .skins");

try {
  const [a, b] = [await open(), await open()];
  await a.goto(BASE);
  await a.waitForSelector("#account-id");
  await a.click("text=상점");
  await a.waitForSelector(".shop a");
  check("the shop shows prices, cheapest first", (await a.locator(".shop li span").allInnerTexts()).join() === "5 CGC,10 CGC,20 CGC");
  check("buying opens the shop page", (await a.getAttribute(".shop a", "href"))!.endsWith("/#nfts"));
  await a.screenshot({ path: `${SHOTS}skins-0-shop.png` });
  await a.keyboard.press("Escape");
  check("the shop closes again", await a.isHidden(".shop"));
  check("a guest sees no skins", !(await skins(a).isVisible()));
  await a.fill("#account-id", "skinner");
  await a.fill("#account-password", crypto.randomUUID());
  await a.click('.account button:has-text("회원가입")');
  await a.waitForSelector(".account-who");
  const token = await a.evaluate(() => localStorage.getItem("weblox.account"));
  const wallet = privateKeyToAccount(generatePrivateKey());
  const post = async (path: string, body: object) => (await fetch(new URL(path, BASE), {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", Origin: new URL(BASE).origin, Authorization: `Bearer ${token}` },
  })).json();
  const { nonce, message } = await post("/api/wallet/challenge", { address: wallet.address });
  await post("/api/wallet/login", { nonce, signature: await wallet.signMessage({ message }) });
  await a.reload();
  await skins(a).waitFor({ state: "visible" });
  check("the owned skins are offered", (await skins(a).locator("label").allInnerTexts()).join() === "기본,용암,황금,얼음", await skins(a).innerText());
  check("a skin for one weapon says so", (await skins(a).locator("legend").innerText()).includes("돌격소총에만"), await skins(a).locator("legend").innerText());
  await a.click('.loadout label:has-text("돌진검")');
  await skins(a).locator("text=황금").click();
  check("the worn skin is marked", await skins(a).locator("input:checked").inputValue() === "gold" && (await skins(a).locator("legend").innerText()).includes("모든 무기"));
  await a.screenshot({ path: `${SHOTS}skins-1-menu.png` });
  await a.click("text=상점");
  check("an owned skin is not sold again, and the wallet to buy with is named",
    (await a.locator(".shop em").allInnerTexts()).join() === "보유 중" && (await a.innerText(".shop section > p:last-child")).includes(wallet.address.slice(0, 6).toLowerCase()), await a.innerText(".shop section > p:last-child"));
  await a.click(".shop header button");
  await a.locator(".loadout").screenshot({ path: `${SHOTS}skins-2-loadout.png` });

  await a.click("#join");
  await a.waitForSelector("#link", { state: "visible" });
  const link = await a.inputValue("#link");
  await b.goto(link);
  await b.fill("#name", "영희");
  await b.click("#join");
  await b.waitForFunction(() => Boolean((window as any).__duel));
  const room = matchMaker.getLocalRoomById(new URL(link).searchParams.get("room"));
  const [idA, idB] = [room.clients[0].sessionId, room.clients[1].sessionId];
  await a.waitForFunction(() => (window as any).__duel.room.state.phase === "live");
  const looks = async (slot: number) => {
    room.setMatch({ ...room.match, phase: "live", ticksLeft: 60 * 90, winner: -1 });
    room.state.players.get(idA).assign({ x: -19, y: 0, z: 1.3, slot });
    room.state.players.get(idB).assign({ x: -19, y: 0, z: -1.3, slot: 0 });
    for (const [page, yaw] of [[a, 0.7], [b, Math.PI]] as const) {
      await page.evaluate(([y, s]) => {
        document.getElementById("menu")!.hidden = true;
        const c = (window as any).__duel.controls; c.yaw = y; c.pitch = -0.06; c.slot = s;
      }, [yaw, slot]);
    }
    await a.waitForTimeout(1500);
  };
  check("the shop is closed during a match", await a.isHidden("text=상점"));
  await looks(0);
  check("every weapon is gold for everyone", ["primarySkin", "secondarySkin", "meleeSkin"].every((k) => room.state.players.get(idA)[k] === 2) && room.state.players.get(idB).primarySkin === 0);
  await a.screenshot({ path: `${SHOTS}skins-3-mine.png` });
  await b.screenshot({ path: `${SHOTS}skins-4-opponent.png` });
  await a.evaluate(() => { document.getElementById("menu")!.hidden = false; });
  await skins(a).locator("text=용암").click();
  await b.waitForFunction((id) => (window as any).__duel.room.state.players.get(id).primarySkin === 1, idA);
  check("a change reaches the opponent during the match", true);
  await looks(0);
  await a.screenshot({ path: `${SHOTS}skins-5-lava.png` });
  await b.screenshot({ path: `${SHOTS}skins-6-opponent-lava.png` });
  check("a skin for the rifle leaves the katana alone", room.state.players.get(idA).melee === Arm.KATANA && room.state.players.get(idA).meleeSkin === 0);

  await a.evaluate(() => { (window as any).__duel.controls.yaw = 0; });
  await a.waitForTimeout(1500);
  room.state.players.get(idB).hp = 1;
  room.pendingHits.push({ attackerId: idA, victimId: idB, arm: Arm.RIFLE, damage: 50, head: false, at: { x: -19, y: 1, z: -1.3 }, from: { x: -19, y: 1, z: 1.3 } });
  while (room.match.phase !== "roundEnd") { await new Promise((done) => setTimeout(done, 5)); }
  // Without a graphics card the pictures take longer than the break between two rounds.
  room.setMatch({ ...room.match, ticksLeft: 60 * 40 });
  await Promise.all([a, b].map((page) => page.waitForSelector("#kill", { state: "visible" })));
  const cards = await Promise.all([a, b].map((page) => page.locator("#kill figcaption > *").allInnerTexts()));
  check("both see the weapon that won the round", cards.join("/") === "내 무기,용암 돌격소총/skinner의 무기,용암 돌격소총", cards);
  await Promise.all([a, b].map((page) => page.waitForSelector("#hud.replaying")));
  await a.waitForTimeout(2200);
  await Promise.all([a.screenshot({ path: `${SHOTS}skins-7-winner.png` }), b.screenshot({ path: `${SHOTS}skins-8-loser.png` })]);
  await a.evaluate(() => { const c = (window as any).__duel.controls; c.tapped |= 16; });
  const jump = await a.waitForSelector("#hud:not(.replaying)").then(() => true);
  check("jumping skips the replay only for the one who jumps", jump && await b.isVisible("#hud.replaying"));
  room.setMatch({ ...room.match, ticksLeft: 1 });
  await Promise.all([a, b].map((page) => page.waitForSelector("#kill", { state: "hidden" })));
  check("the replay ends with the round", await b.isHidden("#hud.replaying"));
  check("the weapon is gone when the next round starts", room.state.phase !== "roundEnd", room.state.phase);

  nfts = null;
  await a.waitForTimeout(15_000);
  await a.reload();
  await a.waitForFunction(() => document.querySelector(".loadout > p")?.textContent?.includes("확인할 수 없다"));
  check("a fault is explained in the menu", true);
} catch (error) {
  check(`stopped: ${error}`, false);
} finally {
  await browser.close();
  await vite.close();
  fake.close();
}
console.log(failed ? `\n${failed} problem(s)` : "\nall good");
process.exit(failed ? 1 : 0);
