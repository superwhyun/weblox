import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { creaseMaterial, outlineMaterial } from "./toon.ts";

export interface InkOptions {
  /** Widths in pixels at reference distance. Zero leaves the line out. */
  outline?: number;
  crease?: number;
  color?: string;
  matrix?: THREE.Matrix4;
  shadow?: boolean;
}

const CREASE_ANGLE = 28;

/** Position-only copy whose normals are averaged, so the outline has no gaps at sharp corners. */
function smoothHull(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const hull = new THREE.BufferGeometry();
  hull.setAttribute("position", geometry.getAttribute("position").clone());
  if (geometry.index) { hull.setIndex(geometry.index.clone()); }
  const merged = mergeVertices(hull, 1e-4);
  merged.computeVertexNormals();
  return merged.toNonIndexed();
}

function constant(count: number, values: readonly number[]): THREE.Float32BufferAttribute {
  const data = new Float32Array(count * values.length);
  for (let i = 0; i < data.length; i++) { data[i] = values[i % values.length]!; }
  return new THREE.Float32BufferAttribute(data, values.length);
}

function strips(geometry: THREE.BufferGeometry, width: number, ink: readonly number[]): THREE.BufferGeometry {
  const edges = new THREE.EdgesGeometry(geometry, CREASE_ANGLE).getAttribute("position");
  const position: number[] = [];
  const other: number[] = [];
  const turn: number[] = [];
  for (let i = 0; i < edges.count; i += 2) {
    const a = [edges.getX(i), edges.getY(i), edges.getZ(i)];
    const b = [edges.getX(i + 1), edges.getY(i + 1), edges.getZ(i + 1)];
    // The far end sees the line the other way round, so its sides are flipped.
    for (const [p, q, side] of [[a, b, 1], [a, b, -1], [b, a, 1], [a, b, -1], [b, a, -1], [b, a, 1]] as const) {
      position.push(...p);
      other.push(...q);
      turn.push(p === b ? -side : side);
    }
  }
  const strip = new THREE.BufferGeometry();
  strip.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  strip.setAttribute("other", new THREE.Float32BufferAttribute(other, 3));
  strip.setAttribute("turn", new THREE.Float32BufferAttribute(turn, 1));
  strip.setAttribute("inkWidth", constant(turn.length, [width]));
  strip.setAttribute("inkColor", constant(turn.length, ink));
  return strip;
}

/**
 * Collects many inked parts and merges them into a few draw calls:
 * one per material, plus one for all outlines and one for all creases.
 */
export class InkBatch {
  private readonly fills = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly quiet = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly hulls: THREE.BufferGeometry[] = [];
  private readonly lines: THREE.BufferGeometry[] = [];

  constructor(private readonly reference: number, private readonly defaultInk: string) {}

  add(source: THREE.BufferGeometry, material: THREE.Material, o: InkOptions = {}): this {
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    if (o.matrix) { geometry.applyMatrix4(o.matrix); }
    const count = geometry.getAttribute("position").count;
    if (!geometry.getAttribute("uv")) { geometry.setAttribute("uv", constant(count, [0, 0])); }
    const target = o.shadow === false ? this.quiet : this.fills;
    target.set(material, [...(target.get(material) ?? []), geometry]);

    const ink = new THREE.Color(o.color ?? this.defaultInk).toArray();
    if (o.outline) {
      const hull = smoothHull(geometry);
      const size = hull.getAttribute("position").count;
      hull.setAttribute("inkWidth", constant(size, [o.outline]));
      hull.setAttribute("inkColor", constant(size, ink));
      this.hulls.push(hull);
    }
    if (o.crease) { this.lines.push(strips(geometry, o.crease, ink)); }
    return this;
  }

  build(): THREE.Group {
    const root = new THREE.Group();
    for (const [parts, castShadow] of [[this.fills, true], [this.quiet, false]] as const) {
      for (const [material, geometries] of parts) {
        const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        root.add(mesh);
      }
    }
    if (this.hulls.length) { root.add(new THREE.Mesh(mergeGeometries(this.hulls), outlineMaterial(this.reference))); }
    if (this.lines.length) {
      const lines = new THREE.Mesh(mergeGeometries(this.lines), creaseMaterial(this.reference));
      lines.frustumCulled = false;
      root.add(lines);
    }
    return root;
  }
}
