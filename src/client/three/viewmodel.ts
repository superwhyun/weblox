import * as THREE from "three";
import { Slot, WEAPONS } from "../../shared/weapons.ts";
import { PALETTE } from "./palette.ts";
import { weaponSet } from "./models.ts";

const REST = [
  new THREE.Vector3(0.24, -0.22, -0.55), new THREE.Vector3(0.22, -0.2, -0.55),
  new THREE.Vector3(0.28, -0.2, -0.5), new THREE.Vector3(0.24, -0.22, -0.5),
];

/** First-person weapon, drawn in its own pass so that it never pokes into walls. */
export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  private readonly holder = new THREE.Group();
  private readonly weapons = weaponSet();
  private readonly flash: THREE.Mesh;
  private slot = -1;
  private kick = 0;
  private draw = 0;
  private swing = 0;
  private bob = 0;
  private flashLeft = 0;
  private readonly sway = new THREE.Vector2();

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd0b090, 2.4));
    const key = new THREE.DirectionalLight(0xfff0d0, 2);
    key.position.set(1, 2, 1);
    this.flash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
    this.flash.visible = false;
    this.scene.add(key, this.holder);
    this.holder.add(...this.weapons, this.flash);
    const hand = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.34), new THREE.MeshLambertMaterial({ color: PALETTE.skin }));
    hand.position.set(0.02, -0.15, 0.26);
    hand.rotation.x = 0.35;
    this.holder.add(hand);
    this.holder.scale.setScalar(0.8);
  }

  fire(slot: number): void {
    if (slot === Slot.MELEE) { this.swing = 1; return; }
    this.kick = 1;
    if (WEAPONS[slot]!.kind === "gun") { this.flashLeft = 0.04; this.flash.rotation.z = Math.random() * 3; }
  }

  look(dx: number, dy: number): void {
    this.sway.x = THREE.MathUtils.clamp(this.sway.x + dx * 0.0004, -0.05, 0.05);
    this.sway.y = THREE.MathUtils.clamp(this.sway.y + dy * 0.0004, -0.05, 0.05);
  }

  update(dt: number, p: { slot: number; speed: number; grounded: boolean; reloading: number; empty: boolean }): void {
    if (p.slot !== this.slot) { this.slot = p.slot; this.draw = 1; this.swing = 0; this.kick = 0; }
    const ease = (v: number, rate: number) => v * Math.exp(-rate * dt);
    this.kick = ease(this.kick, 16);
    this.draw = ease(this.draw, 14);
    this.swing = ease(this.swing, 9);
    this.sway.multiplyScalar(Math.exp(-9 * dt));
    this.flashLeft -= dt;
    if (p.grounded) { this.bob += p.speed * dt * 1.5; }

    const amount = Math.min(1, p.speed / 7) * 0.012;
    const rest = REST[p.slot]!;
    // Reloading dips the weapon and brings it back.
    const dip = Math.sin(Math.PI * p.reloading);
    this.holder.position.set(
      rest.x + Math.sin(this.bob) * amount - this.sway.x - this.swing * 0.22,
      rest.y + Math.abs(Math.cos(this.bob)) * amount + this.sway.y - this.draw * 0.3 - dip * 0.16,
      rest.z + this.kick * 0.07 - this.swing * 0.2,
    );
    this.holder.rotation.set(this.kick * 0.1 - dip * 0.7 - this.draw * 0.6, this.swing * 1.1, dip * 0.5 + this.swing * 0.6);
    this.weapons.forEach((w, i) => { w.visible = i === p.slot && !(i === Slot.GRENADE && p.empty); });
    this.flash.visible = this.flashLeft > 0;
    this.flash.position.set(0, 0.01, p.slot === Slot.RIFLE ? -0.58 : -0.2);
  }
}
