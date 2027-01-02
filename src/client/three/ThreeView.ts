import * as THREE from "three";
import { ARENA_HALF_X, ARENA_HALF_Z } from "../../shared/arena.ts";
import { GRENADE_RADIUS } from "../../shared/grenade.ts";
import { SKINS, type SkinKey } from "../../shared/skins.ts";
import type { Vec3 } from "../../shared/vec.ts";
import type { Frame, GameView, Impact } from "../view.ts";
import { createArena } from "./arenaLook.ts";
import { Arm } from "../../shared/weapons.ts";
import { Avatar } from "./Avatar.ts";
import { armorPlates, fighterParts, NECK } from "./fighterParts.ts";
import { Effects } from "./effects.ts";
import { addSun } from "./light.ts";
import { createScenery } from "./scenery.ts";
import { createSky } from "./sky.ts";
import { Smokes } from "./smoke.ts";
import { inkScreen } from "./toon.ts";
import { ViewModel } from "./viewmodel.ts";
import { createWeapon, flyingModel } from "./weapons.ts";

const FOV = 85;
const MAX_PIXEL_RATIO = 2;
const DUST_INTERVAL = 0.06;
/** Size of the weapon pictures in the menu, in pixels. Nothing is enlarged so far that a picture shows less than `smallest` metres. */
const PICTURE = { width: 384, height: 176, smallest: 0.38, ink: 3.4, background: "#dfe6ee" } as const;

const SPARK = [["#123a63", 1.12], ["#7fd8ff", 1], ["#ffffff", 0.5]] as const;

export class ThreeView implements GameView {
  private readonly world = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 900);
  private readonly hands = new ViewModel();
  private readonly effects = new Effects(this.world, this.camera);
  private readonly avatars = new Map<string, Avatar>();
  private readonly grenades = new Map<string, THREE.Object3D>();
  private readonly smokes = new Smokes(this.world);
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
    for (const [scene, camera, extra] of [[this.world, this.camera, [warmUp.root]], [this.hands.scene, this.hands.camera, []]] as const) {
      const passing = [...extra, ...SKINS.map(({ key }) => createWeapon(Arm.RIFLE, 1, key).root)];
      scene.add(...passing);
      this.gl.compile(scene, camera);
      scene.remove(...passing);
    }
  }

  drawFrame(dt: number, { camera, weapon, players, grenades, smokes }: Frame): void {
    this.camera.position.set(camera.x, camera.y, camera.z);
    this.camera.rotation.set(camera.pitch, camera.yaw, camera.roll);
    this.setZoom(camera.zoom);

    this.sync(this.avatars, players, () => new Avatar(), (a) => a.root);
    for (const pose of players) { this.avatars.get(pose.id)!.update(dt, pose, this.camera); }
    this.sync(this.grenades, grenades, ({ arm }) => flyingModel(arm), (g) => g);
    for (const g of grenades) {
      const mesh = this.grenades.get(g.id)!;
      mesh.position.set(g.x, g.y + (g.arm === Arm.LAUNCHER ? 0 : GRENADE_RADIUS), g.z);
      if (g.arm === Arm.LAUNCHER) { mesh.rotation.set(g.pitch, g.yaw, 0, "YXZ"); } else { mesh.rotation.x -= dt * 9; }
      this.effects.trail(g.id, mesh.position, dt);
    }
    this.kickUpDust(dt, players);
    this.smokes.update(dt, smokes);

    this.effects.update(dt, new Set(grenades.map((g) => g.id)));
    if (weapon) { this.hands.update(dt, weapon); }
    this.render(weapon !== null);
  }

  drawMenu(seconds: number): void {
    this.sync(this.avatars, [], () => new Avatar(), (a) => a.root);
    this.sync(this.grenades, [], () => new THREE.Group(), (g) => g);
    this.smokes.update(1, []);
    this.setZoom(1);
    const a = seconds * 0.06;
    this.camera.position.set(Math.cos(a) * 19, 9.5, Math.sin(a) * 12);
    this.camera.lookAt(-Math.cos(a) * 4, 2.5, -Math.sin(a) * 4);
    this.render(false);
  }

  look(dx: number, dy: number): void { this.hands.look(dx, dy); }
  attack(arm: number, stab = false): void { this.hands.fire(arm, stab); }
  playerAttack(id: string, arm: number): void { this.avatars.get(id)?.attack(arm); }
  tracer(from: Vec3, to: Vec3): void { this.effects.tracer(from, to); }
  damage(at: Vec3, amount: number, kind: "body" | "head" | "kill" | "shield"): void { this.effects.damage(at, amount, kind); }
  jolt(): void { this.hands.jolt(); }
  shieldHit(at: Vec3, broke: boolean): void {
    this.effects.star(at, broke ? 0.5 : 0.24, broke ? 0.25 : 0.14, SPARK);
    this.effects.chips(at, "#9fe3ff", broke ? 26 : 5, broke ? 8 : 4);
  }
  explosion(at: Vec3, radius: number): void { this.effects.explosion(at, radius); }

  impact(at: Vec3, kind: Impact): void {
    if (kind !== "wall") { this.effects.hitStar(at, kind === "head"); return; }
    this.effects.star(at, 0.13, 0.1);
    this.effects.puff(at, 0.07, 3, 0.16);
    this.effects.chips(at, "#8d94a6", 3, 3);
  }

  armorPicture(armor: number): string {
    const parts = fighterParts();
    const head = parts.head.clone();
    head.position.y = NECK;
    const bust = new THREE.Group().add(parts.body.clone(), head);
    const plates = armorPlates(armor);
    if (plates) { bust.add(plates); }
    // Turned so that the chest faces the viewer at an angle.
    bust.rotation.y = -Math.PI * 0.34;
    return this.portrait(new THREE.Group().add(bust));
  }

  picture(arm: number, skin: SkinKey | null): string { 
    const { root } = createWeapon(arm, PICTURE.ink, skin);
    // Pictures show the right side, where a shield is only a thin line.
    if (arm === Arm.SHIELD) { root.rotation.y = -Math.PI * 0.38; }
    return this.portrait(new THREE.Group().add(root));
  }

  /** Drawn on the game's own canvas between two frames, and copied before anyone sees it. */
  private portrait(root: THREE.Object3D): string {
    const { width, height, smallest, background } = PICTURE;
    const scene = new THREE.Scene();
    // Lit from the viewer's side, because the sun of the map would leave this side in shadow.
    const lamp = new THREE.DirectionalLight("#ffffff", 3);
    lamp.position.set(2, 2.2, -0.6);
    scene.add(lamp, root);
    const bounds = new THREE.Box3().setFromObject(root);
    const centre = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const half = Math.max(smallest / 2, size.z * 0.57, (size.y * 0.58 * width) / height);
    const camera = new THREE.OrthographicCamera(-half, half, (half * height) / width, (-half * height) / width, 0.1, 4);
    camera.position.copy(centre).add(new THREE.Vector3(0.9, 0.16, 0.1));
    camera.lookAt(centre);
    this.gl.setPixelRatio(1);
    this.gl.setSize(width, height, false);
    this.gl.getDrawingBufferSize(inkScreen.value);
    this.gl.setClearColor(background);
    this.gl.clear();
    this.gl.render(scene, camera);
    const image = this.gl.domElement.toDataURL();
    this.gl.setClearColor("#000000");
    this.resize();
    return image;
  }

  private setZoom(zoom: number): void {
    const fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / zoom));
    if (Math.abs(fov - this.camera.fov) < 0.001) { return; }
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private kickUpDust(dt: number, players: Frame["players"]): void {
    this.dustIn -= dt;
    if (this.dustIn > 0) { return; }
    this.dustIn = DUST_INTERVAL;
    for (const p of players) { if ((p.sliding || p.dashing) && p.alive) { this.effects.puff({ x: p.x, y: p.y + 0.08, z: p.z }, 0.12, 1, 0.2); } }
  }

  /** Adds objects that are new in `wanted` and removes the ones that are gone. */
  private sync<T, W extends { id: string }>(
    existing: Map<string, T>, wanted: readonly W[], create: (item: W) => T, objectOf: (item: T) => THREE.Object3D,
  ): void {
    for (const entry of wanted) {
      const { id } = entry;
      if (existing.has(id)) { continue; }
      const item = create(entry);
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
    this.gl.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO));
    this.gl.setSize(innerWidth, innerHeight, false);
    this.gl.getDrawingBufferSize(inkScreen.value);
    for (const c of [this.camera, this.hands.camera]) {
      c.aspect = innerWidth / innerHeight;
      c.updateProjectionMatrix();
    }
  }
}
