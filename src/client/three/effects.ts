import * as THREE from "three";
import type { Vec3 } from "../../shared/vec.ts";
import { createFlash } from "./flash.ts";

interface Effect { object: THREE.Object3D; age: number; life: number; update: (t: number, dt: number) => void; }

const WHITE_STAR: readonly (readonly [string, number])[] = [["#3d0410", 1.12], ["#ffffff", 1]];
const GOLD_STAR: readonly (readonly [string, number])[] = [["#5c1a05", 1.12], ["#ffd02b", 1], ["#fffbe0", 0.5]];
const DUST: readonly (readonly [string, number])[] = [["#6d7388", 1.15], ["#eef1f6", 1]];
const NUMBER_COLORS = { body: "#ffffff", head: "#ffd02b", kill: "#ff4a3d", shield: "#7fd8ff" } as const;
/** Height of a damage number, as a share of half the window height. */
const NUMBER_SIZE = 0.13;
const NUMBER_LIFE = 0.85;
const RIGHT = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const TRAIL_POINTS = 26;
const TRAIL_LIFE = 0.55;

const fade = (object: THREE.Object3D, opacity: number): void => {
  object.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) { o.material.opacity = opacity; }
  });
};

/** Frees what an effect created for itself. Shared geometry is kept. */
function release(object: THREE.Object3D, shared: ReadonlySet<THREE.BufferGeometry>): void {
  object.traverse((o) => {
    if (o instanceof THREE.Sprite) { o.material.dispose(); }
    if (!(o instanceof THREE.Mesh)) { return; }
    if (!shared.has(o.geometry)) { o.geometry.dispose(); }
    o.material.dispose();
  });
}

/** Smoke ribbon behind a flying grenade: a white band with a cyan edge. */
class Trail {
  readonly object = new THREE.Group();
  private readonly points: { at: THREE.Vector3; age: number }[] = [];
  private readonly layers = ([["#62d6f2", 1.5], ["#f2fbff", 1]] as const).map(([color, width], i) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setIndex(Array.from({ length: TRAIL_POINTS - 1 }, (_, k) => [k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2]).flat());
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, depthWrite: false }));
    mesh.renderOrder = 1 + i;
    mesh.frustumCulled = false;
    this.object.add(mesh);
    return { geometry, width };
  });

  /** Pass null once the grenade is gone. Returns false when the smoke has cleared. */
  update(dt: number, head: Vec3 | null, camera: THREE.Camera): boolean {
    for (const p of this.points) { p.age += dt; }
    while (this.points.length && this.points.at(-1)!.age > TRAIL_LIFE) { this.points.pop(); }
    if (head) {
      this.points.unshift({ at: new THREE.Vector3(head.x, head.y, head.z), age: 0 });
      this.points.length = Math.min(this.points.length, TRAIL_POINTS);
    }
    for (const { geometry, width } of this.layers) { this.write(geometry, width, camera); }
    return head !== null || this.points.length > 1;
  }

  private write(geometry: THREE.BufferGeometry, width: number, camera: THREE.Camera): void {
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const p = this.points[Math.min(i, this.points.length - 1)];
      if (!p) { position.setXYZ(i * 2, 0, -50, 0).setXYZ(i * 2 + 1, 0, -50, 0); continue; }
      const next = this.points[Math.min(i + 1, this.points.length - 1)]!;
      const before = this.points[Math.max(0, Math.min(i, this.points.length - 1) - 1)]!;
      const side = before.at.clone().sub(next.at).cross(camera.position.clone().sub(p.at)).normalize();
      const size = 0.075 * width * (1 - p.age / TRAIL_LIFE) * (1 + 0.3 * Math.sin(i * 1.7));
      position.setXYZ(i * 2, p.at.x + side.x * size, p.at.y + side.y * size, p.at.z + side.z * size);
      position.setXYZ(i * 2 + 1, p.at.x - side.x * size, p.at.y - side.y * size, p.at.z - side.z * size);
    }
    position.needsUpdate = true;
  }
}

/** Short-lived drawings in the world: tracers, impact stars, explosions, dust, and smoke trails. */
export class Effects {
  private active: Effect[] = [];
  private readonly trails = new Map<string, Trail>();
  private readonly numbers = new Map<string, THREE.Texture>();
  private readonly cube = new THREE.BoxGeometry(1, 1, 1);
  private readonly shared = new Set<THREE.BufferGeometry>([this.cube]);

  constructor(private readonly scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera) {}

  tracer(from: Vec3, to: Vec3): void {
    const a = new THREE.Vector3(from.x, from.y, from.z);
    const b = new THREE.Vector3(to.x, to.y, to.z);
    const length = a.distanceTo(b);
    if (length < 1.5) { return; }
    const root = new THREE.Group();
    for (const [color, width] of [["#ff9d2b", 0.05], ["#fff6c8", 0.024]] as const) {
      const streak = new THREE.Mesh(this.cube, new THREE.MeshBasicMaterial({ color, transparent: true }));
      streak.scale.set(width, width, 1);
      root.add(streak);
    }
    root.lookAt(b.clone().sub(a));
    // A short streak that races along the path reads better than a line over its full length.
    const streak = Math.min(length * 0.45, 7);
    this.add(root, 0.09, (t) => {
      root.position.copy(a).lerp(b, Math.min(1, (streak / 2 + t * (length - streak / 2)) / length));
      for (const child of root.children) { child.scale.z = streak * (1 - t * 0.6); }
      fade(root, 1 - t * t);
    });
  }

  star(at: Vec3, size: number, life = 0.16, layers = GOLD_STAR): void {
    const star = createFlash(size, 1 + Math.floor(Math.random() * 1e6), layers);
    star.position.set(at.x, at.y, at.z);
    // Pull it slightly towards the viewer, so the surface behind does not cut through it.
    star.position.add(this.camera.position.clone().sub(star.position).setLength(0.15));
    const turn = Math.random() * Math.PI * 2;
    this.add(star, life, (t) => {
      star.quaternion.copy(this.camera.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turn));
      star.scale.setScalar(0.55 + 0.6 * Math.sqrt(t));
      fade(star, t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4);
    });
  }

  hitStar(at: Vec3, head: boolean): void {
    this.star(at, head ? 0.42 : 0.28, 0.2, head ? GOLD_STAR : WHITE_STAR);
    this.chips(at, head ? "#ffd02b" : "#f5262b", 7, 5);
  }

  chips(at: Vec3, color: string, count: number, speed: number): void {
    const root = new THREE.Group();
    root.position.set(at.x, at.y, at.z);
    const material = new THREE.MeshBasicMaterial({ color });
    const bits = Array.from({ length: count }, () => {
      const mesh = new THREE.Mesh(this.cube, material);
      root.add(mesh);
      return { mesh, size: 0.03 + Math.random() * 0.04, v: new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(speed * 1.6) };
    });
    this.add(root, 0.35, (t, dt) => {
      for (const { mesh, size, v } of bits) {
        v.y -= 14 * dt;
        mesh.position.addScaledVector(v, dt);
        mesh.rotation.x += dt * 9;
        mesh.scale.setScalar(size * (1 - t));
      }
    });
  }

  /** A cloud of flat puffs that grow and shrink. */
  puff(at: Vec3, size: number, count: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      const offset = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5).multiplyScalar(spread * 2);
      const puff = new THREE.Group();
      DUST.forEach(([color, scale], layer) => {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(size * scale, 9), new THREE.MeshBasicMaterial({ color, transparent: true }));
        disc.position.z = layer * 0.01;
        disc.renderOrder = 1 + layer;
        puff.add(disc);
      });
      const start = new THREE.Vector3(at.x, at.y, at.z);
      this.add(puff, 0.35 + Math.random() * 0.3, (t) => {
        puff.position.copy(start).addScaledVector(offset, Math.sqrt(t));
        puff.quaternion.copy(this.camera.quaternion);
        puff.scale.setScalar(Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85)));
      });
    }
  }

  /** A number that pops up at the hit, rises, and fades. It keeps its size at any distance and through a scope. */
  damage(at: Vec3, amount: number, kind: keyof typeof NUMBER_COLORS): void {
    const texture = this.numberTexture(String(amount), NUMBER_COLORS[kind]);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false, transparent: true }));
    sprite.renderOrder = 20;
    const side = (Math.random() - 0.5) * 0.3;
    const grow = kind === "body" || kind === "shield" ? 1 : 1.35;
    this.add(sprite, NUMBER_LIFE, (t) => {
      const distance = this.camera.position.distanceTo(new THREE.Vector3(at.x, at.y, at.z));
      const unit = distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const size = unit * NUMBER_SIZE * grow * (1 + 0.6 * Math.max(0, 1 - t * 8));
      sprite.scale.set(size * 2, size, 1);
      sprite.position.set(at.x, at.y, at.z)
        .addScaledVector(RIGHT.setFromMatrixColumn(this.camera.matrixWorld, 0), unit * (0.1 + side))
        .addScaledVector(UP, unit * (0.08 + 0.2 * Math.sqrt(t)));
      sprite.material.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    });
  }

  /** There are at most a few hundred different numbers, so each is drawn once and kept. */
  private numberTexture(text: string, color: string): THREE.Texture {
    const key = text + color;
    const known = this.numbers.get(key);
    if (known) { return known; }
    const canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 128 });
    const pen = canvas.getContext("2d")!;
    Object.assign(pen, { font: '400 100px "Black Han Sans", sans-serif', textAlign: "center", textBaseline: "middle", lineJoin: "round", lineWidth: 20, strokeStyle: "#17141f", fillStyle: color });
    pen.strokeText(text, 128, 68);
    pen.fillText(text, 128, 68);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.numbers.set(key, texture);
    return texture;
  }

  explosion(at: Vec3, radius: number): void {
    const centre = { x: at.x, y: at.y + 0.5, z: at.z };
    this.star(centre, radius * 0.5, 0.3, [["#5c1a05", 1.08], ["#ff7a12", 1], ["#ffd02b", 0.72], ["#fffbe0", 0.42]]);
    this.puff(centre, 0.55, 12, 2.1);
    this.chips(centre, "#ffb02b", 18, 11);
  }

  trail(id: string, head: Vec3, dt: number): void {
    let trail = this.trails.get(id);
    if (!trail) {
      trail = new Trail();
      this.trails.set(id, trail);
      this.scene.add(trail.object);
    }
    trail.update(dt, head, this.camera);
  }

  update(dt: number, flying: ReadonlySet<string>): void {
    for (const [id, trail] of this.trails) {
      if (flying.has(id) || trail.update(dt, null, this.camera)) { continue; }
      this.scene.remove(trail.object);
      release(trail.object, this.shared);
      this.trails.delete(id);
    }
    this.active = this.active.filter((e) => {
      e.age += dt;
      if (e.age >= e.life) { this.scene.remove(e.object); release(e.object, this.shared); return false; }
      e.update(e.age / e.life, dt);
      return true;
    });
  }

  private add(object: THREE.Object3D, life: number, update: Effect["update"]): void {
    this.scene.add(object);
    update(0, 0);
    this.active.push({ object, age: 0, life, update });
  }
}
