import * as THREE from "three";
import { BLAST_RADIUS } from "../../shared/grenade.ts";
import type { Vec3 } from "../../shared/vec.ts";

interface Effect { object: THREE.Object3D; age: number; life: number; update: (t: number, dt: number) => void; dispose: () => void; }

/** Short-lived tracers, sparks, and explosions. */
export class Effects {
  private active: Effect[] = [];
  private readonly unit = new THREE.BoxGeometry(1, 1, 1);
  private readonly ball = new THREE.IcosahedronGeometry(1, 2);

  constructor(private readonly scene: THREE.Scene) {}

  tracer(from: Vec3, to: Vec3): void {
    const a = new THREE.Vector3(from.x, from.y, from.z);
    const b = new THREE.Vector3(to.x, to.y, to.z);
    const length = a.distanceTo(b);
    if (length < 1) { return; }
    const material = new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true });
    const mesh = new THREE.Mesh(this.unit, material);
    mesh.position.copy(a).lerp(b, 0.5);
    mesh.lookAt(b);
    mesh.scale.set(0.02, 0.02, length);
    this.add(mesh, 0.08, (t) => { material.opacity = 0.8 * (1 - t); }, () => material.dispose());
  }

  sparks(at: Vec3, color: number, count = 6): void {
    const material = new THREE.MeshBasicMaterial({ color });
    const root = new THREE.Group();
    root.position.set(at.x, at.y, at.z);
    const bits = Array.from({ length: count }, () => {
      const mesh = new THREE.Mesh(this.unit, material);
      mesh.scale.setScalar(0.05);
      root.add(mesh);
      return { mesh, v: new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(6) };
    });
    this.add(root, 0.3, (t, dt) => {
      for (const { mesh, v } of bits) {
        v.y -= 14 * dt;
        mesh.position.addScaledVector(v, dt);
        mesh.scale.setScalar(0.05 * (1 - t));
      }
    }, () => material.dispose());
  }

  explosion(at: Vec3): void {
    // Double-sided, so the flash is still visible from inside the blast.
    const material = new THREE.MeshBasicMaterial({
      color: 0xffb13d, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.ball, material);
    mesh.position.set(at.x, at.y, at.z);
    this.add(mesh, 0.35, (t) => {
      mesh.scale.setScalar(0.3 + BLAST_RADIUS * 0.6 * (1 - (1 - t) ** 3));
      material.opacity = 0.75 * (1 - t);
    }, () => material.dispose());
    this.sparks(at, 0xf4c13d, 24);
  }

  update(dt: number): void {
    this.active = this.active.filter((e) => {
      e.age += dt;
      if (e.age >= e.life) { this.scene.remove(e.object); e.dispose(); return false; }
      e.update(e.age / e.life, dt);
      return true;
    });
  }

  private add(object: THREE.Object3D, life: number, update: Effect["update"], dispose: () => void): void {
    this.scene.add(object);
    update(0, 0);
    this.active.push({ object, age: 0, life, update, dispose });
  }
}
