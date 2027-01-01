import * as THREE from "three";
import type { Vec3 } from "../../shared/vec.ts";

/** Box given by its corners, with textures laid out in world metres so that seams line up between boxes. */
export function worldBox(min: Vec3, max: Vec3, tile = 2): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z);
  geometry.translate((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const p = geometry.getAttribute("position");
  const n = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < p.count; i++) {
    const u = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
    const v = Math.abs(n.getY(i)) > 0.5 ? p.getZ(i) : p.getY(i);
    uv.setXY(i, u / tile, v / tile);
  }
  return geometry;
}

/** Box given by its centre and size. */
export const block = (x: number, y: number, z: number, sx: number, sy: number, sz: number, tile = 2): THREE.BufferGeometry =>
  worldBox({ x: x - sx / 2, y: y - sy / 2, z: z - sz / 2 }, { x: x + sx / 2, y: y + sy / 2, z: z + sz / 2 }, tile);

/** Round bar between two points. */
export function bar(a: readonly [number, number, number], b: readonly [number, number, number], radius: number, sides = 10): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const geometry = new THREE.CylinderGeometry(radius, radius, from.distanceTo(to), sides);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return geometry.applyQuaternion(turn).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

/** Flat outline pulled out to a thickness, with one chamfer along every edge. */
export function extrude(
  outline: readonly (readonly [number, number])[], depth: number, bevel: number,
  holes: readonly (readonly (readonly [number, number])[])[] = [],
): THREE.BufferGeometry {
  const toPoints = (ring: readonly (readonly [number, number])[]) => ring.map(([x, y]) => new THREE.Vector2(x, y));
  const shape = new THREE.Shape(toPoints(outline));
  shape.holes.push(...holes.map((h) => new THREE.Path(toPoints(h))));
  const inner = Math.max(depth - bevel * 2, 0.0001);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: inner, bevelEnabled: bevel > 0, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel,
  });
  return geometry.translate(0, 0, -inner / 2);
}

/** Regular polygon as an outline for `extrude`. */
export const polygon = (radius: number, sides: number, turn = 0): [number, number][] =>
  Array.from({ length: sides }, (_, i) => {
    const a = turn + (i / sides) * Math.PI * 2;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });
