import { Button } from "../shared/buttons.ts";
import type { Command } from "../shared/player.ts";
import { SLOT_COUNT } from "../shared/weapons.ts";

/** Physical key codes, so the controls work with the Korean input mode switched on. */
const KEYS: Record<string, number> = {
  KeyW: Button.FORWARD, ArrowUp: Button.FORWARD, KeyS: Button.BACK, ArrowDown: Button.BACK,
  KeyA: Button.LEFT, ArrowLeft: Button.LEFT, KeyD: Button.RIGHT, ArrowRight: Button.RIGHT,
  Space: Button.JUMP, ShiftLeft: Button.SLIDE, KeyC: Button.SLIDE, KeyR: Button.RELOAD,
  KeyF: Button.QUICK_MELEE, KeyG: Button.QUICK_UTILITY,
};
const RADIANS_PER_PIXEL = 0.0022;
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

  constructor(private readonly target: HTMLElement) {
    addEventListener("keydown", (e) => this.keyDown(e));
    addEventListener("keyup", (e) => this.held.delete(e.code));
    addEventListener("blur", () => this.releaseAll());
    addEventListener("mousedown", (e) => {
      if (!this.locked) { return; }
      if (e.button === 2) { this.aiming = true; }
      if (e.button !== 0) { return; }
      this.firing = true;
      this.tapped |= Button.FIRE;
    });
    addEventListener("mouseup", (e) => {
      if (e.button === 0) { this.firing = false; }
      if (e.button === 2) { this.aiming = false; }
    });
    addEventListener("contextmenu", (e) => { if (this.locked) { e.preventDefault(); } });
    addEventListener("mousemove", (e) => this.look(e));
    addEventListener("wheel", (e) => {
      if (this.locked) { this.slot = (this.slot + (e.deltaY > 0 ? 1 : SLOT_COUNT - 1)) % SLOT_COUNT; }
    }, { passive: true });
    document.addEventListener("pointerlockchange", () => {
      if (!this.locked) { this.releaseAll(); }
      this.onLockChange(this.locked);
    });
  }

  get locked(): boolean { return document.pointerLockElement === this.target; }
  get viewPitch(): number { return Math.min(MAX_PITCH, this.pitch + this.recoil); }

  async lock(): Promise<void> { await this.target.requestPointerLock(); }
  unlock(): void { if (this.locked) { document.exitPointerLock(); } }

  setSensitivity(value: number): void {
    this.sensitivity = value;
    localStorage.setItem(SENSITIVITY_KEY, String(value));
  }

  face(yaw: number): void { this.yaw = yaw; this.pitch = 0; this.recoil = 0; this.slot = 0; }
  kick(amount: number): void { this.recoil = Math.min(0.12, this.recoil + amount); }
  update(dt: number): void { this.recoil *= Math.exp(-RECOIL_RECOVERY * dt); }

  /** Input for one fixed step. Uses up any pending taps. */
  sample(): Command {
    let buttons = this.tapped | (this.firing ? Button.FIRE : 0) | (this.aiming ? Button.AIM : 0);
    for (const code of this.held) { buttons |= KEYS[code] ?? 0; }
    this.tapped = 0;
    return { buttons, yaw: this.yaw, pitch: this.viewPitch, slot: this.slot };
  }

  private keyDown(e: KeyboardEvent): void {
    if (!this.locked) { return; }
    e.preventDefault();
    if (e.repeat) { return; }
    const digit = /^Digit([1-4])$/.exec(e.code);
    if (digit) { this.slot = Number(digit[1]) - 1; return; }
    this.held.add(e.code);
    this.tapped |= KEYS[e.code] ?? 0;
  }

  private look(e: MouseEvent): void {
    if (!this.locked) { return; }
    const scale = (RADIANS_PER_PIXEL * this.sensitivity) / this.zoom;
    // Kept within one turn, because the angle travels as a 32-bit float.
    this.yaw = (this.yaw - e.movementX * scale) % (Math.PI * 2);
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - e.movementY * scale));
    this.onLook(e.movementX, e.movementY);
  }

  private releaseAll(): void { this.held.clear(); this.firing = false; this.aiming = false; this.tapped = 0; }
}
