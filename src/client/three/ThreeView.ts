import * as THREE from "three";
import { GRENADE_RADIUS } from "../../shared/grenade.ts";
import type { Vec3 } from "../../shared/vec.ts";
import type { Frame, GameView, Impact } from "../view.ts";
import { Effects } from "./effects.ts";
import { Avatar } from "./models.ts";
import { PALETTE } from "./palette.ts";
import { ViewModel } from "./viewmodel.ts";
import { createWorld } from "./world.ts";

const FOV = 85;
const MAX_PIXEL_RATIO = 2;
const IMPACTS: Record<Impact, { color: number; count: number }> = {
  wall: { color: PALETTE.cream, count: 4 },
  body: { color: PALETTE.coral, count: 8 },
  head: { color: PALETTE.sun, count: 8 },
};

export class ThreeView implements GameView {
  private readonly world = createWorld();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 200);
  private readonly hands = new ViewModel();
  private readonly effects = new Effects(this.world);
  private readonly avatars = new Map<string, Avatar>();
  private readonly grenades = new Map<string, THREE.Object3D>();
  private readonly grenadeGeometry = new THREE.IcosahedronGeometry(GRENADE_RADIUS, 1);
  private readonly grenadeMaterial = new THREE.MeshLambertMaterial({ color: PALETTE.tealDark });
  private readonly gl: THREE.WebGLRenderer;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.gl.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO));
    this.gl.shadowMap.enabled = true;
    this.gl.autoClear = false;
    this.camera.rotation.order = "YXZ";
    addEventListener("resize", () => this.resize());
    this.resize();
  }

  drawFrame(dt: number, { camera, weapon, players, grenades }: Frame): void {
    this.camera.position.set(camera.x, camera.y, camera.z);
    this.camera.rotation.set(camera.pitch, camera.yaw, camera.roll);

    this.sync(this.avatars, players, () => new Avatar(PALETTE.coral, PALETTE.coralDark), (a) => a.root);
    for (const pose of players) { this.avatars.get(pose.id)!.update(dt, pose); }
    this.sync(this.grenades, grenades, () => this.createGrenade(), (g) => g);
    for (const g of grenades) { this.grenades.get(g.id)!.position.set(g.x, g.y + GRENADE_RADIUS, g.z); }

    this.effects.update(dt);
    if (weapon) { this.hands.update(dt, weapon); }
    this.render(weapon !== null);
  }

  drawMenu(seconds: number): void {
    this.sync(this.avatars, [], () => new Avatar(0, 0), (a) => a.root);
    this.sync(this.grenades, [], () => this.createGrenade(), (g) => g);
    this.camera.position.set(Math.cos(seconds * 0.08) * 25, 15, Math.sin(seconds * 0.08) * 19);
    this.camera.lookAt(0, 0, 0);
    this.render(false);
  }

  look(dx: number, dy: number): void { this.hands.look(dx, dy); }
  attack(slot: number): void { this.hands.fire(slot); }
  tracer(from: Vec3, to: Vec3): void { this.effects.tracer(from, to); }
  impact(at: Vec3, kind: Impact): void { this.effects.sparks(at, IMPACTS[kind].color, IMPACTS[kind].count); }
  explosion(at: Vec3): void { this.effects.explosion(at); }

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

  private createGrenade(): THREE.Mesh {
    const mesh = new THREE.Mesh(this.grenadeGeometry, this.grenadeMaterial);
    mesh.castShadow = true;
    return mesh;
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
    for (const c of [this.camera, this.hands.camera]) {
      c.aspect = innerWidth / innerHeight;
      c.updateProjectionMatrix();
    }
  }
}
