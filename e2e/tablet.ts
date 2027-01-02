/**
 * Plays against the computer the way an iPad does: a browser that cannot capture the mouse, and a touch screen.
 * It is still Chrome, so the real Safari has to be tried by hand.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { Button } from "../src/shared/buttons.ts";

/** Keeps test matches out of the real ranking. */
process.env.WEBLOX_DB = ":memory:";
const PORT = 5196;
const WIDTH = 1180;
const HEIGHT = 820;
const SHOTS = new URL("./shots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = ""): void => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${detail === "" ? "" : JSON.stringify(detail)}`);
  if (!ok) { failed++; }
};

const vite = await createServer({ server: { port: PORT, strictPort: true }, logLevel: "warn" });
await vite.listen();
const browser = await chromium.launch({ channel: "chrome", args: process.platform === "darwin" ? ["--use-angle=metal"] : ["--enable-unsafe-swiftshader"] });
try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, hasTouch: true });
  await context.addInitScript("globalThis.__name = (f) => f; delete Element.prototype.requestPointerLock;");
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (e) => check(`page error: ${e.message}`, false));
  const cdp = await context.newCDPSession(page);
  type Finger = { x: number; y: number; id: number };
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: Finger[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const middle = async (selector: string) => { const b = (await page.locator(selector).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const look = () => page.evaluate(() => {
    const { controls, game } = (window as any).__duel;
    const { buttons, slot } = controls.sample();
    return { yaw: controls.yaw, pitch: controls.pitch, buttons, slot, shots: game.sim.shotSeq, x: game.sim.x, z: game.sim.z, scope: game.sim.scopeTicks };
  });
  const turned = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

  await page.goto(`http://localhost:${PORT}/`);
  await page.click("#solo button:nth-of-type(1)");
  await page.waitForSelector("#menu", { state: "hidden" });
  check("one click starts the game without a captured mouse", await page.evaluate(() => document.pointerLockElement === null));
  await page.waitForFunction(() => (window as any).__duel.room.state.phase === "live");

  // Mouse and keyboard.
  await page.mouse.move(600, 400);
  const still = await look();
  await page.mouse.move(700, 400);
  const right = await look();
  check("moving the mouse turns the view", Math.abs(turned(still.yaw, right.yaw) + 0.22) < 0.01, turned(still.yaw, right.yaw));
  await page.waitForTimeout(300);
  check("a resting cursor does not turn the view", (await look()).yaw === right.yaw);
  await page.mouse.move(WIDTH - 1, 400);
  const edge = await look();
  await page.waitForTimeout(300);
  check("a cursor at the edge does not turn the view", (await look()).yaw === edge.yaw);
  for (const [key, way] of [["KeyQ", 1], ["KeyE", -1]] as const) {
    const from = (await look()).yaw;
    await page.keyboard.down(key);
    await page.waitForTimeout(300);
    await page.keyboard.up(key);
    const to = (await look()).yaw;
    await page.waitForTimeout(200);
    check(`${key} turns the view while it is down`, turned(from, to) * way > 0.1 && (await look()).yaw === to, turned(from, to));
  }
  await page.mouse.move(600, 400);
  await page.keyboard.down("KeyW");
  await page.mouse.down({ button: "right" });
  await page.mouse.down();
  await page.waitForTimeout(500);
  const busy = await look();
  check("walking, aiming, and shooting work together", busy.buttons === (Button.FORWARD | Button.AIM | Button.FIRE) && busy.shots > still.shots && busy.scope > 0, busy);
  await page.mouse.up();
  await page.mouse.up({ button: "right" });
  await page.keyboard.up("KeyW");
  check("letting go stops everything", (await look()).buttons === 0);
  check("the screen buttons stay away from a mouse", await page.isHidden(".pad-fire"));

  await page.keyboard.press("Escape");
  await page.waitForSelector("#menu", { state: "visible" });
  check("Esc opens the menu", true);
  await page.screenshot({ path: `${SHOTS}tablet-1-menu.png` });
  await page.tap("#resume");
  await page.waitForSelector("#menu", { state: "hidden" });
  check("a tap brings up the screen buttons", await page.isVisible(".pad-fire"));

  // Fingers: one walks, one shoots and turns.
  const thumb = { x: 160, y: 600, id: 1 };
  const fire = { ...(await middle(".pad-fire")), id: 2 };
  const aim = { ...(await middle(".pad-aim")), id: 2 };
  await touch("touchStart", [aim]);
  await touch("touchEnd", []);
  check("a tap on aim keeps the sight up", (await look()).buttons === Button.AIM);
  await touch("touchStart", [aim]);
  await touch("touchEnd", []);
  check("a second tap lowers it", (await look()).buttons === 0);
  const before = await look();
  await touch("touchStart", [thumb]);
  await touch("touchMove", [{ ...thumb, y: 540 }]);
  await touch("touchStart", [{ ...thumb, y: 540 }, fire]);
  await touch("touchMove", [{ ...thumb, y: 540 }, { ...fire, x: fire.x - 50 }]);
  await page.waitForTimeout(500);
  const both = await look();
  check("two fingers walk, shoot, and turn", both.buttons === (Button.FORWARD | Button.FIRE) && both.shots > before.shots && turned(before.yaw, both.yaw) > 0.1, both);
  await page.screenshot({ path: `${SHOTS}tablet-2-touch.png` });
  await touch("touchEnd", []);
  check("lifting both stops everything", (await look()).buttons === 0);
  const knife = { ...(await middle("#slots li:nth-child(3)")), id: 3 };
  // A new round puts the first weapon back in hand, so one tap may come at the wrong moment.
  let second: string | null = "";
  for (let tries = 0; tries < 8 && second !== "찌르기"; tries++) {
    await touch("touchStart", [knife]);
    await touch("touchEnd", []);
    await page.waitForTimeout(400);
    second = await page.textContent(".pad-aim");
  }
  check("a tap on the slots changes the weapon and the name of its second attack", second === "찌르기", second);
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}tablet-3-portrait.png` });
  await page.tap(".touch-menu");
  await page.waitForSelector("#menu", { state: "visible" });
  check("the menu button opens the menu", true);
} finally {
  await browser.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
