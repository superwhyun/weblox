import { Button } from "../shared/buttons.ts";
import { make } from "./dom.ts";
import { byId } from "./hud.ts";
import { stickButtons } from "./steering.ts";

/** How far the knob travels from the middle of the stick, in pixels. */
const STICK_TRAVEL = 56;

/** Buttons under the right thumb. The names are also their places in touch.css. */
const PADS = [
  ["fire", "공격", Button.FIRE], ["aim", "조준", Button.AIM], ["jump", "점프", Button.JUMP], ["slide", "앉기", Button.SLIDE],
  ["reload", "장전", Button.RELOAD], ["melee", "근접", Button.QUICK_MELEE], ["utility", "도구", Button.QUICK_UTILITY],
] as const;

interface Hooks {
  look(dx: number, dy: number): void;
  press(button: number): void;
  pickSlot(slot: number): void;
  menu(): void;
}

interface Finger { use: "stick" | "look" | "pad"; x: number; y: number; button: number; pad?: HTMLElement; }

/**
 * Controls drawn on the screen. A finger on the left moves, any other finger turns the view,
 * and a finger on a button turns the view too, so that one thumb can shoot and aim.
 */
export class TouchPad {
  private readonly root = make("div", "touch");
  private readonly stick = make("div", "stick");
  private readonly knob = make("i");
  private readonly aim: HTMLElement;
  private readonly fingers = new Map<number, Finger>();
  private moving = 0;
  /** A sight stays up after one tap, because the thumb is needed for shooting. */
  private sighted = false;
  private hasSight = false;

  constructor(private readonly hooks: Hooks) {
    this.root.id = "touch";
    this.root.hidden = true;
    this.stick.append(this.knob);
    const menu = make("button", "touch-menu", "메뉴");
    menu.type = "button";
    menu.onclick = () => hooks.menu();
    const pads = PADS.map(([name, label, button]) => {
      const pad = make("div", `pad pad-${name}`, label);
      pad.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "mouse") { this.pressPad(e, pad, button); }
      });
      return pad;
    });
    this.aim = pads[1]!;
    this.root.append(this.stick, ...pads, menu);
    document.body.append(this.root);

    this.root.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" || e.target !== this.root) { return; }
      this.show(true);
      // The weapon slots belong to the HUD, which lies under this layer.
      const under = document.elementsFromPoint(e.clientX, e.clientY);
      const slot = [...byId("slots").children].findIndex((li) => under.includes(li));
      if (slot >= 0) { hooks.pickSlot(slot); return; }
      const use = e.clientX < innerWidth * 0.42 && !this.uses("stick") ? "stick" : "look";
      this.fingers.set(e.pointerId, { use, x: e.clientX, y: e.clientY, button: 0 });
      if (use === "stick") {
        this.stick.style.left = `${e.clientX}px`;
        this.stick.style.top = `${e.clientY}px`;
        this.stick.classList.add("held");
      }
    });
    addEventListener("pointermove", (e) => this.move(e));
    addEventListener("pointerup", (e) => this.lift(e.pointerId));
    addEventListener("pointercancel", (e) => this.lift(e.pointerId));
    // Keeps Safari from scrolling, zooming, and making up mouse clicks out of touches.
    this.root.addEventListener("touchstart", (e) => { if (!menu.contains(e.target as Node)) { e.preventDefault(); } }, { passive: false });
  }

  /** Everything held down right now. */
  get buttons(): number {
    let buttons = this.moving | (this.sighted ? Button.AIM : 0);
    for (const { button } of this.fingers.values()) { buttons |= button; }
    return buttons;
  }

  set active(on: boolean) { this.root.hidden = !on; this.release(); }

  /** The menu button stays when the rest is hidden, because not every keyboard has an Esc key. */
  show(on: boolean): void {
    document.body.classList.toggle("touching", on);
    if (!on) { this.release(); }
  }

  /** Names the second attack of the weapon in hand, and hides the button when there is none. */
  describeAim(label: string, isSight: boolean): void {
    if (this.aim.textContent !== label) { this.aim.textContent = label; this.aim.hidden = label === ""; }
    this.hasSight = isSight;
    if (!isSight) { this.sighted = false; }
    this.aim.classList.toggle("on", this.sighted);
  }

  release(): void {
    for (const id of [...this.fingers.keys()]) { this.lift(id); }
    this.sighted = false;
  }

  private uses(use: Finger["use"]): boolean { return [...this.fingers.values()].some((f) => f.use === use); }

  private pressPad(e: PointerEvent, pad: HTMLElement, button: number): void {
    const toggles = button === Button.AIM && this.hasSight;
    if (toggles) { this.sighted = !this.sighted; } else { this.hooks.press(button); }
    pad.classList.add("held");
    this.fingers.set(e.pointerId, { use: "pad", x: e.clientX, y: e.clientY, button: toggles ? 0 : button, pad });
  }

  private move(e: PointerEvent): void {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) { return; }
    const dx = e.clientX - finger.x;
    const dy = e.clientY - finger.y;
    if (finger.use === "stick") {
      const reach = Math.min(1, STICK_TRAVEL / (Math.hypot(dx, dy) || 1));
      this.knob.style.transform = `translate(${dx * reach}px, ${dy * reach}px)`;
      this.moving = stickButtons(dx, dy);
      return;
    }
    finger.x = e.clientX;
    finger.y = e.clientY;
    this.hooks.look(dx, dy);
  }

  private lift(id: number): void {
    const finger = this.fingers.get(id);
    if (!finger) { return; }
    this.fingers.delete(id);
    finger.pad?.classList.remove("held");
    if (finger.use !== "stick") { return; }
    this.moving = 0;
    this.stick.classList.remove("held");
    this.stick.removeAttribute("style");
    this.knob.style.transform = "";
  }
}
