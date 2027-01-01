import * as THREE from "three";
import { beforeAll, expect, test, vi } from "vitest";
import { ARENA } from "../src/shared/arena.ts";

/** Parallel faces closer than this flicker when seen from across the map. */
const MIN_GAP = 0.012;
const MIN_SIDE = 0.02;

interface Face { part: string; material: unknown; axis: number; sign: number; at: number; rect: [number, number, number, number]; }
const faces: Face[] = [];

/** Axis-aligned faces of one part, as rectangles. */
function facesOf(geometry: THREE.BufferGeometry, material: unknown, part: string): Face[] {
  const p = geometry.getAttribute("position");
  const found = new Map<string, Face>();
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3(p.getX(i + k), p.getY(i + k), p.getZ(i + k))) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize().toArray();
    const axis = normal.findIndex((n) => Math.abs(n) > 0.999);
    if (axis < 0) { continue; }
    const sign = Math.sign(normal[axis]!);
    const at = a.getComponent(axis);
    const key = `${axis}${sign}${at.toFixed(4)}`;
    const face = found.get(key) ?? { part, material, axis, sign, at, rect: [Infinity, -Infinity, Infinity, -Infinity] };
    for (const v of [a, b, c]) {
      const [u, w] = [v.getComponent((axis + 1) % 3), v.getComponent((axis + 2) % 3)];
      face.rect = [Math.min(face.rect[0], u), Math.max(face.rect[1], u), Math.min(face.rect[2], w), Math.max(face.rect[3], w)];
    }
    found.set(key, face);
  }
  return [...found.values()];
}

/** Nobody can see a face that is buried in a solid box or lies under the ground. */
function isHidden(f: Face, u: number, w: number): boolean {
  const point = [0, 0, 0];
  point[f.axis] = f.at + f.sign * 0.03;
  point[(f.axis + 1) % 3] = u;
  point[(f.axis + 2) % 3] = w;
  const [x, y, z] = point as [number, number, number];
  return y < 0 || ARENA.some((b) => x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z);
}

beforeAll(async () => {
  // Textures need a canvas, but their content does not matter here.
  const brush = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => brush }) });
  const { InkBatch } = await import("../src/client/three/InkBatch.ts");
  const add = InkBatch.prototype.add;
  let count = 0;
  vi.spyOn(InkBatch.prototype, "add").mockImplementation(function (this: InstanceType<typeof InkBatch>, source, material, o = {}) {
    const flat = source.index ? source.toNonIndexed() : source.clone();
    if (o.matrix) { flat.applyMatrix4(o.matrix); }
    faces.push(...facesOf(flat, material, `part ${count++}`));
    return add.call(this, source, material, o);
  });
  const { createArena } = await import("../src/client/three/arenaLook.ts");
  const { createScenery } = await import("../src/client/three/scenery.ts");
  createArena();
  createScenery();
});

test("no two surfaces of different colours share a plane, which would make them flicker", () => {
  const clashes: string[] = [];
  const sorted = [...faces].sort((a, b) => a.axis - b.axis || a.sign - b.sign || a.at - b.at);
  sorted.forEach((a, i) => {
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      if (b.axis !== a.axis || b.sign !== a.sign || b.at - a.at > MIN_GAP) { break; }
      if (a.material === b.material) { continue; }
      const [u0, u1] = [Math.max(a.rect[0], b.rect[0]), Math.min(a.rect[1], b.rect[1])];
      const [w0, w1] = [Math.max(a.rect[2], b.rect[2]), Math.min(a.rect[3], b.rect[3])];
      if (u1 - u0 < MIN_SIDE || w1 - w0 < MIN_SIDE) { continue; }
      if (isHidden(a, (u0 + u1) / 2, (w0 + w1) / 2)) { continue; }
      clashes.push(`${"xyz"[a.axis]}${a.sign > 0 ? "+" : "-"} ${a.at.toFixed(3)}/${b.at.toFixed(3)} at ${((u0 + u1) / 2).toFixed(1)}, ${((w0 + w1) / 2).toFixed(1)}`);
    }
  });
  expect(faces.length).toBeGreaterThan(1000);
  expect(clashes).toEqual([]);
});
