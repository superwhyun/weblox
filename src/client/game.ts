import { Callbacks, type Room } from "@colyseus/sdk";
import { Predict } from "@colyseus/sdk/predict";
import { ARENA, SPAWNS } from "../shared/arena.ts";
import { resolveShots } from "../shared/combat.ts";
import { EYE_OFFSET, INTERP_DELAY_MS } from "../shared/constants.ts";
import type { ServerMessages } from "../shared/messages.ts";
import { ammoOf, armOf, eyeOf, handOf, isScoped, SIM_FIELDS, stepPlayer, type Action, type Command, type SimState } from "../shared/player.ts";
import type { DuelState, Grenade, Player, PlayerInput } from "../shared/schema.ts";
import { skinIn } from "../shared/skins.ts";
import { isShieldUp } from "../shared/shield.ts";
import { distance, type Vec3 } from "../shared/vec.ts";
import { Arm, GRENADE_FUSE_TICKS, SCOPE_TICKS, Slot, WEAPONS } from "../shared/weapons.ts";
import type { Controls } from "./controls.ts";
import type { Hud } from "./hud.ts";
import type { Sound } from "./sound.ts";
import type { CameraPose, GameView, HeldWeapon, PlayerPose } from "./view.ts";

/** A jump longer than this is a respawn, so it should cut instead of glide. */
const TELEPORT_DISTANCE = 4;
const STRIDE_METRES = 2.6;
const SLIDE_TILT = 0.045;
/** The view widens a little during a dash. */
const DASH_ZOOM = 0.86;
/**
 * Average gap between prediction and server, in metres, that points to a bug.
 * Dying causes one harmless jump, because the client hears about it half a round trip late.
 */
const DRIFT_WARNING = 0.5;

interface Deps { view: GameView; controls: Controls; hud: Hud; sound: Sound; }

/** Runs one joined room: sends input, predicts the local player, and tells the view what to draw. */
export class Game {
  private readonly predict;
  private readonly input;
  private readonly me;
  private lastFrame = 0;
  private eyeY = 0;
  private roll = 0;
  private stride = 0;
  private wasSliding = false;
  private wasReloading = false;
  private wasDashing = false;
  private foeDashing = false;
  private wasHealing = false;
  private rush = 1;

  constructor(private readonly room: Room<any, DuelState>, private readonly self: Player, private readonly deps: Deps) {
    this.predict = Predict.get(room, { mode: "lerp", delay: INTERP_DELAY_MS });
    this.predict.attachAll("players", { fields: ["x", "y", "z", "height", "pitch"], snap: TELEPORT_DISTANCE } as never);
    this.predict.attachAll("players", { fields: ["yaw"], angle: true } as never);
    this.predict.attachAll("grenades", { fields: ["x", "y", "z"] } as never);
    this.input = room.input<PlayerInput>({ mode: "reliable" });
    this.me = this.predict.reconciler<SimState, Command>(self as SimState, {
      input: this.input as never,
      fields: SIM_FIELDS,
      snap: TELEPORT_DISTANCE,
      // Also switches on the drift measurements that the browser test reads.
      warnOnDivergence: DRIFT_WARNING,
      step: (ctx, state, cmd) => {
        const action = stepPlayer(state, cmd, ctx.dt, ARENA);
        // Replays repeat steps that already happened, so they must stay silent.
        if (action && !ctx.isReplay) { this.onAttack(state, cmd, action); }
      },
    });
    this.listen();
    deps.controls.onLook = (dx, dy) => deps.view.look(dx, dy);
  }

  get drift(): { ema: number; peak: number } { return this.me.drift; }
  get sim(): SimState { return this.me.state; }

  frame(now: number): void {
    const dt = Math.min(0.1, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;
    const { controls, view, hud } = this.deps;
    controls.update(dt);
    for (let steps = this.predict.tick(now); steps > 0; steps--) {
      Object.assign(this.input.data, controls.sample());
      this.input.send();
    }
    this.playMovementSounds(dt);
    hud.update(this.room.state, this.self, this.foe(), this.sim, this.room.clock.smoothedRtt());
    const camera = this.cameraPose(dt);
    this.deps.sound.listen(camera, camera.yaw);
    view.drawFrame(dt, {
      camera,
      weapon: this.sim.alive && !(isScoped(this.sim) && WEAPONS[armOf(this.sim)]!.scoped) ? this.heldWeapon() : null,
      players: this.otherPlayers(),
      grenades: [...this.room.state.grenades].map(([id, g]) => ({ id, ...this.positionOf(g), arm: g.arm, yaw: g.yaw, pitch: g.pitch })),
      smokes: [...this.room.state.smokes].map(([id, { x, y, z }]) => ({ id, x, y, z })),
    });
  }

  private foe(): Player | undefined {
    for (const [id, p] of this.room.state.players) { if (id !== this.room.sessionId) { return p; } }
    return undefined;
  }

  private positionOf(entity: Player | Grenade): Vec3 {
    const value = (f: "x" | "y" | "z") => this.predict.value(entity as Player, f);
    return { x: value("x"), y: value("y"), z: value("z") };
  }

  private cameraPose(dt: number): CameraPose {
    const { controls } = this.deps;
    const at = this.positionOf(this.self);
    const eye = at.y + (this.sim.alive ? this.sim.height - EYE_OFFSET : 0.3);
    // Softens stairs and crouching, but follows jumps and falls exactly.
    const soft = this.sim.grounded && Math.abs(eye - this.eyeY) < 1.5;
    this.eyeY = soft ? eye + (this.eyeY - eye) * Math.exp(-22 * dt) : eye;
    const tilt = this.sim.slideTicks > 0 ? SLIDE_TILT : 0;
    this.roll += (tilt - this.roll) * Math.min(1, dt * 12);
    controls.zoom = this.sim.alive ? 1 + (WEAPONS[armOf(this.sim)]!.zoom - 1) * (this.sim.scopeTicks / SCOPE_TICKS) ** 2 : 1;
    const held = WEAPONS[armOf(this.sim)]!;
    controls.touch.describeAim(held.zoom > 1 ? "조준" : held.backstab ? "찌르기" : armOf(this.sim) === Arm.KATANA ? "돌진" : "", held.zoom > 1);
    this.rush += ((this.sim.dashTicks > 0 ? DASH_ZOOM : 1) - this.rush) * Math.min(1, dt * 18);
    return { zoom: controls.zoom * this.rush, x: at.x, y: this.eyeY, z: at.z, yaw: controls.yaw, pitch: controls.viewPitch, roll: this.roll };
  }

  private otherPlayers(): PlayerPose[] {
    return [...this.room.state.players]
      .filter(([id]) => id !== this.room.sessionId)
      .map(([id, p]) => ({
        id, ...this.positionOf(p),
        yaw: this.predict.value(p, "yaw"), pitch: this.predict.value(p, "pitch"), height: this.predict.value(p, "height"),
        forward: -p.vx * Math.sin(p.yaw) - p.vz * Math.cos(p.yaw), right: p.vx * Math.cos(p.yaw) - p.vz * Math.sin(p.yaw),
        grounded: p.grounded, sliding: p.slideTicks > 0, dashing: p.dashTicks > 0, arm: armOf(p), skin: skinIn(handOf(p), p), armor: p.armor, shielded: isShieldUp(p), alive: p.alive,
      }));
  }

  private heldWeapon(): HeldWeapon {
    const s = this.sim;
    return {
      healing: s.healing, aim: s.scopeTicks / SCOPE_TICKS, arm: armOf(s), skin: skinIn(handOf(s), this.self), speed: Math.hypot(s.vx, s.vz), grounded: s.grounded, empty: ammoOf(s, handOf(s)) === 0, raised: isShieldUp(s), cooking: s.cookTicks / GRENADE_FUSE_TICKS,
      reloading: s.reloadTicks > 0 ? 1 - s.reloadTicks / WEAPONS[armOf(s)]!.reloadTicks : 0,
    };
  }

  private playMovementSounds(dt: number): void {
    const s = this.sim;
    const { sound } = this.deps;
    const sliding = s.slideTicks > 0;
    if (sliding && !this.wasSliding) { sound.slide(); }
    if (s.reloadTicks > 0 && !this.wasReloading) { sound.reload(armOf(s)); }
    if (s.reloadTicks === 0 && this.wasReloading) { sound.stopReload(); }
    if (s.healing > 0 && !this.wasHealing) { sound.healing(); }
    this.wasHealing = s.healing > 0;
    if (s.dashTicks > 0 && !this.wasDashing) { sound.dash(); }
    this.wasDashing = s.dashTicks > 0;
    const foe = this.foe();
    const foeDashing = foe !== undefined && foe.dashTicks > 0;
    if (foeDashing && !this.foeDashing) { sound.dash(this.volumeAt(foe)); }
    this.foeDashing = foeDashing;
    this.wasSliding = sliding;
    this.wasReloading = s.reloadTicks > 0;
    if (s.grounded && !sliding && s.alive) { this.stride += Math.hypot(s.vx, s.vz) * dt; }
    if (this.stride > STRIDE_METRES) { this.stride = 0; sound.step(); }
  }

  /** Immediate feedback for our own attack. Whether it hit is the server's call. */
  private onAttack(state: SimState, cmd: Command, action: Action): void {
    const { sound, controls, view, hud } = this.deps;
    if (action.kind === "heal") { sound.healed(); hud.healed(); return; }
    view.attack(action.arm, action.stab);
    if (action.kind === "grenade") { sound.throwing(); return; }
    sound.shot(action.arm);
    controls.kick(WEAPONS[action.arm]!.kick);
    if (action.kind !== "gun") { return; }
    const shots = resolveShots(state, cmd.yaw, cmd.pitch, action, null, ARENA);
    const { from } = shots[0]!;
    const right = { x: Math.cos(cmd.yaw), z: -Math.sin(cmd.yaw) };
    const muzzle = { x: from.x + right.x * 0.2, y: from.y - 0.16, z: from.z + right.z * 0.2 };
    for (const { to } of shots) { view.tracer(muzzle, to); view.impact(to, "wall"); }
  }

  private volumeAt(p: Vec3): number { return Math.max(0.12, 1 - distance(p, this.sim) / 45); }

  private on<K extends keyof ServerMessages>(type: K, handler: (message: ServerMessages[K]) => void): void {
    this.room.onMessage(type, handler as never);
  }

  private listen(): void {
    const { sound, hud, controls, view } = this.deps;
    const callbacks = Callbacks.get(this.room as Room<any, any>) as any;

    callbacks.listen("phase", (phase: string) => {
      if (phase === "countdown" || phase === "waiting") {
        controls.face(SPAWNS[((this.self.team + this.room.state.round) % 2) as 0 | 1].yaw);
      }
      if (phase === "live") { sound.beep(true); }
    });
    callbacks.listen("secondsLeft", () => { if (this.room.state.phase === "countdown") { sound.beep(false); } });

    this.on("shot", (m) => {
      sound.shot(m.arm, m.from);
      view.playerAttack(m.by, m.arm);
      if (WEAPONS[m.arm]!.kind !== "gun") { return; }
      for (const to of m.to) { view.tracer({ ...m.from, y: m.from.y - 0.2 }, to); view.impact(to, "wall"); }
    });
    this.on("hit", (m) => {
      if (m.blocked > 0) {
        view.shieldHit(m.at, m.broke);
        view.damage(m.at, m.blocked, "shield");
        sound.clang(m.broke, this.volumeAt(m.at));
      }
      if (m.damage === 0) { return; }
      hud.hit(m.head, m.killed);
      if (m.killed) { sound.kill(); } else { sound.hit(m.head); }
      view.impact(m.at, m.head ? "head" : "body");
      view.damage(m.at, m.damage, m.killed ? "kill" : m.head ? "head" : "body");
    });
    this.on("hurt", (m) => {
      if (m.blocked > 0) { view.jolt(); sound.clang(m.broke); }
      // Nothing is left to hold, so the main weapon comes out by itself.
      if (m.broke && this.sim.slot === Slot.SECONDARY) { controls.take(Slot.PRIMARY); }
      if (m.damage === 0) { return; }
      const eye = eyeOf(this.sim);
      const bearing = Math.atan2(-(m.from.x - eye.x), -(m.from.z - eye.z));
      hud.hurt(controls.yaw - bearing);
      sound.hurt();
    });
    this.on("explosion", (m) => { view.explosion(m.at, m.radius); sound.explosion(m.at); });
  }
}
