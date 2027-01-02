import { Button } from "../shared/buttons.ts";
import type { Command } from "../shared/player.ts";
import { SLOT_COUNT } from "../shared/weapons.ts";
import { edgePush } from "./steering.ts";
import { TouchPad } from "./touch.ts";

/** Physical key codes, so the controls work with the Korean input mode switched on. */
const KEYS: Record<string, number> = {
  KeyW: Button.FORWARD, ArrowUp: Button.FORWARD, KeyS: Button.BACK, ArrowDown: Button.BACK,
  KeyA: Button.LEFT, ArrowLeft: Button.LEFT, KeyD: Button.RIGHT, ArrowRight: Button.RIGHT,
  Space: Button.JUMP, ShiftLeft: Button.SLIDE, KeyC: Button.SLIDE, KeyR: Button.RELOAD,
  KeyF: Button.QUICK_MELEE, KeyG: Button.QUICK_UTILITY,
};
const RADIANS_PER_PIXEL = 0.0022;
/** A finger has less room than a mouse, so each pixel turns further. */
const TOUCH_GAIN = 2;
/** Turning speed with the cursor right at the edge of the screen, in mouse pixels per second. */
const EDGE_SPEED = { x: 1300, y: 600 } as const;
const MAX_PITCH = Math.PI / 2 - 0.02;
const RECOIL_RECOVERY = 9;
const SENSITIVITY_KEY = "weblox.sensitivity";

export class Controls {
  yaw = 0;
  pitch = 0;
  sensitivity = Number(localStorage.getItem(SENSITIVITY_KEY)) || 1;
  onLook: (dx: number, dy: number) => void = () => {};
  onLockChange: (locked: boolean) => void = () => {};

  private readonly held = new Set<string>();
  /** Magnification of the scope. The view turns slower by the same factor. */
  zoom = 1;
  private firing = false;
  private aiming = false;
  /** Presses waiting for a step, so that a tap shorter than one step still counts once. */
  private tapped = 0;
  private slot = 0;
  private recoil = 0;
  /** Playing without a captured mouse: with fingers, or where the browser cannot capture one, as on an iPad. */
  private free = false;
  private lastPointer = "mouse";
  /** Where the cursor is while it is not captured. Null until it moves. */
  private cursor: { x: number; y: number } | null = null;
  private push = { x: 0, y: 0 };
  readonly touch = new TouchPad({
    look: (dx, dy) => this.look(dx * TOUCH_GAIN, dy * TOUCH_GAIN),
    press: (button) => { this.tapped |= button; },
    pickSlot: (slot) => { this.slot = slot; },
    menu: () => this.unlock(),
  });

  /** Takes the weapon of a slot in hand, as its number key does. */
  take(slot: number): void { this.slot = slot; }

  constructor(private readonly target: HTMLElement) {
    addEventListener("keydown", (e) => this.keyDown(e));
    addEventListener("keyup", (e) => this.held.delete(e.code));
    addEventListener("blur", () => this.releaseAll());
    addEventListener("mousedown", (e) => {
      if (!this.captured) { return; }
      if (e.button === 2) { this.aiming = true; }
      if (e.button !== 0) { return; }
      this.firing = true;
      this.tapped |= Button.FIRE;
    });
    addEventListener("mouseup", (e) => {
      if (this.free) { return; }
      if (e.button === 0) { this.firing = false; }
      if (e.button === 2) { this.aiming = false; }
    });
    addEventListener("contextmenu", (e) => { if (this.locked) { e.preventDefault(); } });
    addEventListener("mousemove", (e) => { if (this.captured) { this.look(e.movementX, e.movementY); } });
    addEventListener("pointerdown", (e) => { this.lastPointer = e.pointerType; }, { capture: true });
    for (const type of ["pointerdown", "pointermove", "pointerup"] as const) { addEventListener(type, (e) => this.freeMouse(e)); }
    document.documentElement.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") { return; }
      this.cursor = null;
      // Going up to the address bar must not tip the view, but turning sideways goes on.
      this.push.y = 0;
    });
    // Leaving the page frees a captured mouse and so opens the menu. This does the same without one.
    document.addEventListener("visibilitychange", () => { if (document.hidden && this.free) { this.unlock(); } });
    addEventListener("wheel", (e) => {
      if (this.locked) { this.slot = (this.slot + (e.deltaY > 0 ? 1 : SLOT_COUNT - 1)) % SLOT_COUNT; }
    }, { passive: true });
    document.addEventListener("pointerlockchange", () => {
      if (this.captured) { this.setFree(false); } else { this.releaseAll(); }
      this.onLockChange(this.locked);
    });
  }

  /** False on iPads and iPhones, in every browser. */
  get canCapture(): boolean { return "requestPointerLock" in this.target; }
  private get captured(): boolean { return document.pointerLockElement === this.target; }
  /** The game has the controls, with or without a captured mouse. */
  get locked(): boolean { return this.captured || this.free; }
  get viewPitch(): number { return Math.min(MAX_PITCH, this.pitch + this.recoil); }

  async lock(): Promise<void> {
    if (this.canCapture && this.lastPointer === "mouse") { await this.target.requestPointerLock(); return; }
    this.setFree(true);
    this.touch.show(this.lastPointer !== "mouse");
    this.onLockChange(true);
  }

  unlock(): void {
    if (this.captured) { document.exitPointerLock(); return; }
    if (!this.free) { return; }
    this.setFree(false);
    this.releaseAll();
    this.onLockChange(false);
  }

  setSensitivity(value: number): void {
    this.sensitivity = value;
    localStorage.setItem(SENSITIVITY_KEY, String(value));
  }

  face(yaw: number): void { this.yaw = yaw; this.pitch = 0; this.recoil = 0; this.slot = 0; }
  kick(amount: number): void { this.recoil = Math.min(0.12, this.recoil + amount); }
  update(dt: number): void {
    this.recoil *= Math.exp(-RECOIL_RECOVERY * dt);
    if (this.free && (this.push.x || this.push.y)) { this.look(this.push.x * EDGE_SPEED.x * dt, this.push.y * EDGE_SPEED.y * dt); }
  }

  /** Input for one fixed step. Uses up any pending taps. */
  sample(): Command {
    let buttons = this.tapped | this.touch.buttons | (this.firing ? Button.FIRE : 0) | (this.aiming ? Button.AIM : 0);
    for (const code of this.held) { buttons |= KEYS[code] ?? 0; }
    this.tapped = 0;
    return { buttons, yaw: this.yaw, pitch: this.viewPitch, slot: this.slot };
  }

  private keyDown(e: KeyboardEvent): void {
    if (!this.locked) { return; }
    e.preventDefault();
    if (e.repeat) { return; }
    // A captured mouse is freed by the browser itself.
    if (this.free && e.code === "Escape") { this.unlock(); return; }
    const digit = /^Digit([1-4])$/.exec(e.code);
    if (digit) { this.slot = Number(digit[1]) - 1; return; }
    this.held.add(e.code);
    this.tapped |= KEYS[e.code] ?? 0;
  }

  private setFree(on: boolean): void {
    this.free = on;
    this.touch.active = on;
    this.cursor = null;
    this.push = { x: 0, y: 0 };
  }

  /** Turns the view by how far the cursor went, and keeps turning while it rests against an edge. */
  private freeMouse(e: PointerEvent): void {
    if (!this.free || e.pointerType !== "mouse") { return; }
    const from = this.cursor ?? { x: e.clientX, y: e.clientY };
    const moved = e.clientX !== from.x || e.clientY !== from.y;
    this.cursor = { x: e.clientX, y: e.clientY };
    if (moved || e.type === "pointerdown") { this.touch.show(false); }
    if (moved) {
      this.look(e.clientX - from.x, e.clientY - from.y);
      this.push = { x: edgePush(e.clientX, innerWidth), y: edgePush(e.clientY, innerHeight) };
    }
    // Pressing a second button arrives as a move, so only the full set of buttons is reliable.
    const onMenuButton = e.target instanceof Element && e.target.closest("button") !== null;
    const firing = (e.buttons & 1) !== 0 && !onMenuButton;
    if (firing && !this.firing) { this.tapped |= Button.FIRE; }
    this.firing = firing;
    this.aiming = (e.buttons & 2) !== 0;
  }

  private look(dx: number, dy: number): void {
    const scale = (RADIANS_PER_PIXEL * this.sensitivity) / this.zoom;
    // Kept within one turn, because the angle travels as a 32-bit float.
    this.yaw = (this.yaw - dx * scale) % (Math.PI * 2);
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - dy * scale));
    this.onLook(dx, dy);
  }

  private releaseAll(): void { this.held.clear(); this.firing = false; this.aiming = false; this.tapped = 0; this.touch.release(); }
}
