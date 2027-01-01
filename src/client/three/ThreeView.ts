import * as THREE from "three";
import { ARENA_HALF_X, ARENA_HALF_Z } from "../../shared/arena.ts";
import { GRENADE_RADIUS } from "../../shared/grenade.ts";
import type { Vec3 } from "../../shared/vec.ts";
import type { Frame, GameView, Impact } from "../view.ts";
import { createArena } from "./arenaLook.ts";
import { Avatar } from "./Avatar.ts";
import { Effects } from "./effects.ts";
import { addSun } from "./light.ts";
import { createScenery } from "./scenery.ts";
import { createSky } from "./sky.ts";
import { inkScreen } from "./toon.ts";
import { ViewModel } from "./viewmodel.ts";
import { grenadeModel } from "./weapons.ts";

const FOV = 85;
const MAX_PIXEL_RATIO = 2;
const DUST_INTERVAL = 0.06;

export class ThreeView implements GameView {
  private readonly world = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 900);
  private readonly hands = new ViewModel();
  private readonly effects = new Effects(this.world, this.camera);
  private readonly avatars = new Map<string, Avatar>();
  private readonly grenades = new Map<string, THREE.Object3D>();
  private readonly grenade = grenadeModel(0.7);
  private readonly gl: THREE.WebGLRenderer;
  private dustIn = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.gl.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO));
    this.gl.shadowMap.enabled = true;
    this.gl.autoClear = false;
    this.camera.rotation.order = "YXZ";
    addSun(this.world, { x: ARENA_HALF_X, z: ARENA_HALF_Z });
    this.world.add(createSky(this.gl), createArena(), createScenery());
    addEventListener("resize", () => this.resize());
    this.resize();
    // Compile every shader now, so that the first shot does not stutter.
    const warmUp = new Avatar();
    this.world.add(warmUp.root);
    this.gl.compile(this.world, this.camera);
    this.gl.compile(this.hands.scene, this.hands.camera);
    this.world.remove(warmUp.root);
  }

  drawFrame(dt: number, { camera, weapon, players, grenades }: Frame): void {
    this.camera.position.set(camera.x, camera.y, camera.z);
    this.camera.rotation.set(camera.pitch, camera.yaw, camera.roll);

    this.sync(this.avatars, players, () => new Avatar(), (a) => a.root);
    for (const pose of players) { this.avatars.get(pose.id)!.update(dt, pose, this.camera); }
    this.sync(this.grenades, grenades, () => this.grenade.clone(), (g) => g);
    for (const g of grenades) {
      const mesh = this.grenades.get(g.id)!;
      mesh.position.set(g.x, g.y + GRENADE_RADIUS, g.z);
      mesh.rotation.x -= dt * 9;
      this.effects.trail(g.id, mesh.position, dt);
    }
    this.kickUpDust(dt, players);

    this.effects.update(dt, new Set(grenades.map((g) => g.id)));
    if (weapon) { this.hands.update(dt, weapon); }
    this.render(weapon !== null);
  }

  drawMenu(seconds: number): void {
    this.sync(this.avatars, [], () => new Avatar(), (a) => a.root);
    this.sync(this.grenades, [], () => this.grenade.clone(), (g) => g);
    const a = seconds * 0.06;
    this.camera.position.set(Math.cos(a) * 19, 9.5, Math.sin(a) * 12);
    this.camera.lookAt(-Math.cos(a) * 4, 2.5, -Math.sin(a) * 4);
    this.render(false);
  }

  look(dx: number, dy: number): void { this.hands.look(dx, dy); }
  attack(slot: number): void { this.hands.fire(slot); }
  playerAttack(id: string, slot: number): void { this.avatars.get(id)?.attack(slot); }
  tracer(from: Vec3, to: Vec3): void { this.effects.tracer(from, to); }
  explosion(at: Vec3): void { this.effects.explosion(at); }

  impact(at: Vec3, kind: Impact): void {
    if (kind !== "wall") { this.effects.hitStar(at, kind === "head"); return; }
    this.effects.star(at, 0.13, 0.1);
    this.effects.puff(at, 0.07, 3, 0.16);
    this.effects.chips(at, "#8d94a6", 3, 3);
  }

  private kickUpDust(dt: number, players: Frame["players"]): void {
    this.dustIn -= dt;
    if (this.dustIn > 0) { return; }
    this.dustIn = DUST_INTERVAL;
    for (const p of players) { if (p.sliding && p.alive) { this.effects.puff({ x: p.x, y: p.y + 0.08, z: p.z }, 0.12, 1, 0.2); } }
  }

  /** Adds objects that are new in `wanted` and removes the ones that are gone. */
  private sync<T>(
    existing: Map<string, T>, wanted: readonly { id: string }[], create: () => T, objectOf: (item: T) => THREE.Object3D,
  ): void {
    for (const { id } of wanted) {
      if (existing.has(id)) { continue; }
      const item = create();
      existing.set(id, item);
      this.world.add(objectOf(item));
    }
    for (const [id, item] of existing) {
      if (wanted.some((w) => w.id === id)) { continue; }
      this.world.remove(objectOf(item));
      existing.delete(id);
    }
  }

  private render(withWeapon: boolean): void {
    this.gl.clear();
    this.gl.render(this.world, this.camera);
    if (!withWeapon) { return; }
    this.gl.clearDepth();
    this.gl.render(this.hands.scene, this.hands.camera);
  }

  private resize(): void {
    this.gl.setSize(innerWidth, innerHeight, false);
    this.gl.getDrawingBufferSize(inkScreen.value);
    for (const c of [this.camera, this.hands.camera]) {
      c.aspect = innerWidth / innerHeight;
      c.updateProjectionMatrix();
    }
  }
}
