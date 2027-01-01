import * as THREE from "three";

/**
 * Organic shapes described as distance fields: negative inside, positive outside.
 * Limbs, hands, and cloth folds blend smoothly this way, which boxes cannot do.
 */
export type Sdf = (x: number, y: number, z: number) => number;
export type Triple = readonly [number, number, number];

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export function capsule(a: Triple, b: Triple, startRadius: number, endRadius = startRadius): Sdf {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    const t = clamp01(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / lengthSquared);
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - startRadius - (endRadius - startRadius) * t;
  };
}

export const roundBox = (centre: Triple, half: Triple, radius: number): Sdf => (x, y, z) => {
  const qx = Math.abs(x - centre[0]) - half[0] + radius;
  const qy = Math.abs(y - centre[1]) - half[1] + radius;
  const qz = Math.abs(z - centre[2]) - half[2] + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - radius;
};

/** Joins shapes with a fillet of size `k`. */
export const blend = (k: number, first: Sdf, ...rest: Sdf[]): Sdf => (x, y, z) => {
  let d = first(x, y, z);
  for (const shape of rest) {
    const e = shape(x, y, z);
    const h = Math.max(k - Math.abs(d - e), 0) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  return d;
};

export const carve = (shape: Sdf, hole: Sdf): Sdf => (x, y, z) => Math.max(shape(x, y, z), -hole(x, y, z));

/** Turns a distance field into a smooth mesh, using the surface nets method. */
export function meshSdf(sdf: Sdf, lo: Triple, hi: Triple, cell: number): THREE.BufferGeometry {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1;
  const ny = Math.ceil((hi[1] - lo[1]) / cell) + 1;
  const nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const strides = [1, nx, nx * ny] as const;
  const values = new Float32Array(nx * ny * nz);
  for (let k = 0, n = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) { values[n++] = sdf(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell); }
    }
  }

  const vertexOf = new Int32Array(values.length).fill(-1);
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const o = i * strides[0] + j * strides[1] + k * strides[2];
        const centre = crossing(values, o, strides);
        if (!centre) { continue; }
        vertexOf[o] = position.length / 3;
        const x = lo[0] + (i + centre[0]) * cell;
        const y = lo[1] + (j + centre[1]) * cell;
        const z = lo[2] + (k + centre[2]) * cell;
        position.push(x, y, z);
        const h = cell * 0.6;
        const gx = sdf(x + h, y, z) - sdf(x - h, y, z);
        const gy = sdf(x, y + h, z) - sdf(x, y - h, z);
        const gz = sdf(x, y, z + h) - sdf(x, y, z - h);
        const length = Math.hypot(gx, gy, gz) || 1;
        normal.push(gx / length, gy / length, gz / length);
      }
    }
  }
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const o = i + j * strides[1] + k * strides[2];
        for (let axis = 0; axis < 3; axis++) {
          const inside = values[o]! < 0;
          if (inside === values[o + strides[axis]!]! < 0) { continue; }
          const u = strides[(axis + 1) % 3]!;
          const v = strides[(axis + 2) % 3]!;
          const [a, b, c, d] = [vertexOf[o]!, vertexOf[o - u]!, vertexOf[o - u - v]!, vertexOf[o - v]!];
          index.push(...(inside ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Average point where the surface cuts the edges of one grid cell, or null if it does not. */
function crossing(values: Float32Array, origin: number, strides: readonly [number, number, number]): Triple | null {
  const sum = [0, 0, 0];
  let hits = 0;
  for (let axis = 0; axis < 3; axis++) {
    const uAxis = (axis + 1) % 3;
    const vAxis = (axis + 2) % 3;
    for (let corner = 0; corner < 4; corner++) {
      const u = corner & 1;
      const v = corner >> 1;
      const at = origin + u * strides[uAxis]! + v * strides[vAxis]!;
      const p = values[at]!;
      const q = values[at + strides[axis]!]!;
      if (p < 0 === q < 0) { continue; }
      sum[axis]! += p / (p - q);
      sum[uAxis]! += u;
      sum[vAxis]! += v;
      hits++;
    }
  }
  return hits ? [sum[0]! / hits, sum[1]! / hits, sum[2]! / hits] : null;
}
