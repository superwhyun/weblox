import * as THREE from "three";

const DIRECTION = new THREE.Vector3(-0.52, 0.74, 0.42);
const SHADOW_SIZE = 4096;

/** The only light. Its strength is set so that a surface facing it reaches exactly 1 in the toon shader. */
export function addSun(scene: THREE.Scene, shadowRange: { x: number; z: number } | null): void {
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
  sun.position.copy(DIRECTION).multiplyScalar(60);
  if (shadowRange) {
    const reach = Math.hypot(shadowRange.x, shadowRange.z) + 2;
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    sun.shadow.normalBias = 0.04;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 120 });
  }
  scene.add(sun);
}
