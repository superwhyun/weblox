import * as THREE from "three";
import { seededRandom } from "./noise.ts";

const LAYERS: readonly (readonly [string, number])[] = [["#5c1a05", 1.1], ["#ff7a12", 1], ["#ffd02b", 0.72], ["#fffbe0", 0.4]];
const SPIKES = 7;

/** A flat, uneven star in ink, orange, yellow, and white. It always faces the camera. */
export function createFlash(size: number, seed = 5, layers = LAYERS): THREE.Group {
  const random = seededRandom(seed);
  const reach = Array.from({ length: SPIKES * 2 }, (_, i) => (i % 2 ? 0.3 + random() * 0.12 : 0.7 + random() * 0.6));
  const group = new THREE.Group();
  layers.forEach(([color, scale], i) => {
    const points = reach.map((r, k) => {
      const a = (k / reach.length) * Math.PI * 2;
      return new THREE.Vector2(Math.cos(a), Math.sin(a)).multiplyScalar(r * size * scale);
    });
    const mesh = new THREE.Mesh(
      new THREE.ShapeGeometry(new THREE.Shape(points)),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true }),
    );
    mesh.position.z = i * size * 0.01;
    mesh.renderOrder = 2 + i;
    group.add(mesh);
  });
  return group;
}
