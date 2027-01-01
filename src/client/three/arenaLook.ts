import * as THREE from "three";
import { ARENA, ARENA_HALF_X, ARENA_HALF_Z, type Box, type BoxKind } from "../../shared/arena.ts";
import { bar, block, extrude, polygon, worldBox } from "./geometry.ts";
import { InkBatch, type InkOptions } from "./InkBatch.ts";
import { INK } from "./palette.ts";
import { hazardTexture, panelTexture, signTexture, slabTexture } from "./textures.ts";
import { toonMaterial } from "./toon.ts";

const THICK: InkOptions = { outline: 2.6, crease: 1.7 };
const THIN: InkOptions = { outline: 1.7, crease: 1.1 };
/** How far decoration may stick out of a wall at head height without players visibly clipping into it. */
const RELIEF = 0.06;
/** How far an edge strip stays below the surface it runs along. */
const TRIM_DROP = 0.03;

function createMaterials() {
  const panel = panelTexture();
  const slab = slabTexture();
  const team = (name: "blue" | "orange") => toonMaterial(name, { brush: 0.09, brushScale: 1.3 });
  return {
    wall: toonMaterial("wall", { map: panel, brush: 0.05, brushScale: 0.7 }),
    floor: toonMaterial("floor", { map: slab, brush: 0.03, brushScale: 0.5 }),
    deck: toonMaterial("deck", { map: slab, brush: 0.05, brushScale: 0.7 }),
    plain: toonMaterial("wall", { brush: 0.06, brushScale: 1.2 }),
    dark: toonMaterial("dark", { brush: 0.08, brushScale: 2 }),
    yellow: toonMaterial("yellow", { brush: 0.08, brushScale: 1.4 }),
    white: toonMaterial("white", { brush: 0.05, brushScale: 1.4 }),
    hazard: toonMaterial("yellow", { map: hazardTexture(), brush: 0.04 }),
    /** Blue on the first team's half of the map, orange on the other. */
    team: [team("blue"), team("orange")] as const,
  };
}
type Materials = ReturnType<typeof createMaterials>;

interface Brush { batch: InkBatch; m: Materials; }
type Painter = (brush: Brush, b: Box, team: 0 | 1) => void;

const size = (b: Box) => ({ x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z });
const centre = (b: Box) => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });

/** A band around a box, sticking out by `out`, between two heights. */
const band = (b: Box, y0: number, y1: number, out: number): THREE.BufferGeometry =>
  worldBox({ x: b.min.x - out, y: y0, z: b.min.z - out }, { x: b.max.x + out, y: y1, z: b.max.z + out }, 1);

/** The box without its top few centimetres, for pieces whose cap forms the top. Two tops at one height would flicker. */
const belowCap = (b: Box): THREE.BufferGeometry => worldBox(b.min, { ...b.max, y: b.max.y - 0.05 });

const PAINTERS: Record<BoxKind, Painter> = {
  floor: ({ batch, m }, b) => { batch.add(worldBox(b.min, b.max), m.floor); },

  wall: ({ batch, m }, b) => {
    batch.add(worldBox(b.min, b.max), m.wall, THICK);
    batch.add(band(b, b.max.y - 0.05, b.max.y + 0.3, 0.14), m.dark, THIN);
  },

  shield: ({ batch, m }, b, team) => {
    const s = size(b);
    const c = centre(b);
    batch.add(belowCap(b), m.wall, THICK);
    batch.add(band(b, b.max.y - 0.16, b.max.y, 0.05), m.dark, THIN);
    batch.add(band(b, 0, 0.3, 0.05), m.dark, THIN);
    // Chevrons on both faces point out the way to the balcony stairs.
    for (const x of [-1, 1]) {
      for (const z of [-1.7, -0.1, 1.5]) {
        const arrow = extrude([[0, 0.3], [0.5, 0.3], [1.1, 1.3], [0.5, 2.3], [0, 2.3], [0.6, 1.3]], 0.06, 0.015);
        if (team === 1) { arrow.scale(-1, 1, 1); flip(arrow); }
        arrow.rotateY(-Math.PI / 2).translate(c.x + x * (s.x / 2), 0.15, c.z + z);
        batch.add(arrow, m.team[team], THIN);
      }
    }
  },

  container: ({ batch, m }, b, team) => {
    const s = size(b);
    const inset = 0.07;
    batch.add(worldBox({ x: b.min.x + inset, y: b.min.y, z: b.min.z + inset }, { x: b.max.x - inset, y: b.max.y - inset, z: b.max.z - inset }), m.team[team], { crease: 1.4 });
    const ribs = Math.round(s.x / 0.42);
    for (let i = 0; i < ribs; i++) {
      const x = b.min.x + 0.3 + (i + 0.25) * ((s.x - 0.6) / ribs);
      for (const z of [b.min.z + inset / 2, b.max.z - inset / 2]) {
        batch.add(block(x, b.min.y + s.y / 2, z, 0.2, s.y - 0.36, inset), m.team[team], { crease: 1 });
      }
    }
    // Steel frame along every edge.
    const t = 0.18;
    for (const x of [b.min.x + t / 2, b.max.x - t / 2]) {
      for (const z of [b.min.z + t / 2, b.max.z - t / 2]) { batch.add(block(x, b.min.y + s.y / 2, z, t, s.y, t), m.dark, THIN); }
      for (const y of [b.min.y + t / 2, b.max.y - t / 2]) { batch.add(block(x, y, (b.min.z + b.max.z) / 2, t, t, s.z - 0.02), m.dark, THIN); }
    }
    for (const z of [b.min.z + t / 2, b.max.z - t / 2]) {
      for (const y of [b.min.y + t / 2, b.max.y - t / 2]) { batch.add(block((b.min.x + b.max.x) / 2, y, z, s.x - 0.02, t, t), m.dark, THIN); }
    }
    // Doors with locking bars on both ends.
    for (const [x, out] of [[b.min.x, -1], [b.max.x, 1]] as const) {
      const c = centre(b);
      batch.add(block(x - out * 0.03, c.y, c.z, 0.06, s.y - 0.4, 0.06), m.dark, { crease: 1 });
      for (const z of [-0.75, -0.35, 0.35, 0.75]) {
        batch.add(bar([x - out * 0.01, 0.25, c.z + z], [x - out * 0.01, s.y - 0.25, c.z + z], 0.03, 6), m.white, { outline: 1.3 });
      }
    }
  },

  crate: ({ batch, m }, b, team) => {
    const s = size(b);
    const c = centre(b);
    const e = 0.17;
    const sunk = 0.06;
    batch.add(worldBox({ x: b.min.x + sunk, y: b.min.y, z: b.min.z + sunk }, { x: b.max.x - sunk, y: b.max.y - sunk, z: b.max.z - sunk }, 1), m.team[team], { crease: 1.4 });
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) { batch.add(block(c.x + x * (s.x - e) / 2, c.y, c.z + z * (s.z - e) / 2, e, s.y, e), m.dark, THIN); }
    }
    for (const y of [-1, 1]) {
      const at = c.y + y * (s.y - e) / 2;
      for (const k of [-1, 1]) {
        batch.add(block(c.x, at, c.z + k * (s.z - e) / 2, s.x - e * 2, e, e), m.dark, THIN);
        batch.add(block(c.x + k * (s.x - e) / 2, at, c.z, e, e, s.z - e * 2), m.dark, THIN);
      }
    }
    // A raised white plate on each side.
    const plate = Math.min(s.x, s.y) * 0.34;
    for (const k of [-1, 1]) {
      batch.add(block(c.x, c.y, c.z + k * (s.z / 2 - sunk + 0.015), plate, plate, 0.03), m.white, { crease: 1.1 });
      batch.add(block(c.x + k * (s.x / 2 - sunk + 0.015), c.y, c.z, 0.03, plate, plate), m.white, { crease: 1.1 });
    }
  },

  barrier: ({ batch, m }, b) => {
    const s = size(b);
    const c = centre(b);
    const w = s.x / 2;
    // Road-barrier profile: wide foot, narrow top.
    const profile = extrude([[-w, 0], [w, 0], [w, 0.22], [w * 0.55, 0.5], [w * 0.45, s.y], [-w * 0.45, s.y], [-w * 0.55, 0.5], [-w, 0.22]], s.z, 0.03);
    batch.add(profile.translate(c.x, b.min.y, c.z), m.plain, THICK);
    batch.add(block(c.x, b.min.y + s.y * 0.76, c.z, w * 1.02, 0.3, s.z + 0.06, 0.8), m.hazard, THIN);
  },

  machine: ({ batch, m }, b) => {
    const s = size(b);
    const c = centre(b);
    batch.add(worldBox(b.min, b.max), m.white, THICK);
    batch.add(band(b, b.min.y, b.min.y + 0.16, 0.03), m.dark, THIN);
    for (let y = b.min.y + 0.36; y < b.max.y - 0.3; y += 0.17) {
      for (const k of [-1, 1]) {
        batch.add(block(c.x, y, c.z + k * s.z / 2, s.x - 0.4, 0.08, 0.05), m.dark, { crease: 0.9 });
        batch.add(block(c.x + k * s.x / 2, y, c.z, 0.05, 0.08, s.z - 0.4), m.dark, { crease: 0.9 });
      }
    }
    // Fan on top, kept low enough not to hide anyone.
    const r = Math.min(s.x, s.z) * 0.38;
    const ring = extrude(polygon(r, 20), 0.1, 0.02, [polygon(r * 0.84, 20).reverse()]);
    batch.add(ring.rotateX(-Math.PI / 2).translate(c.x, b.max.y + 0.05, c.z), m.dark, THIN);
    for (let i = 0; i < 5; i++) {
      const blade = extrude([[0.05, -0.03], [r * 0.8, -r * 0.2], [r * 0.8, r * 0.16], [0.05, 0.06]], 0.03, 0.005);
      batch.add(blade.rotateX(-Math.PI / 2).rotateY((i * Math.PI * 2) / 5).translate(c.x, b.max.y + 0.03, c.z), m.yellow, THIN);
    }
  },

  pier: ({ batch, m }, b, team) => {
    batch.add(worldBox(b.min, b.max), m.wall, THICK);
    batch.add(band(b, b.min.y, b.min.y + 0.35, RELIEF), m.dark, THIN);
    batch.add(band(b, b.max.y - 0.42, b.max.y - 0.14, RELIEF), m.team[team], THIN);
  },

  deck: ({ batch, m }, b) => {
    batch.add(worldBox(b.min, b.max), m.deck, THICK);
    batch.add(band(b, b.max.y - 0.18, b.max.y - TRIM_DROP, 0.05), m.yellow, THIN);
  },

  stair: ({ batch, m }, b) => {
    const s = size(b);
    const c = centre(b);
    batch.add(worldBox(b.min, b.max), m.deck, THIN);
    // The edge people step onto is the one facing away from the next step up.
    const climbsEast = ARENA.some((o) => Math.abs(o.min.x - b.max.x) < 0.01 && o.min.z < c.z && o.max.z > c.z && o.max.y > b.max.y);
    const nose = climbsEast ? b.min.x : b.max.x;
    batch.add(block(nose, b.max.y - 0.04, c.z, 0.12, 0.11, s.z + 0.03), m.yellow, THIN);
  },

  bridge: ({ batch, m }, b) => {
    const s = size(b);
    const c = centre(b);
    batch.add(worldBox(b.min, b.max), m.deck, THICK);
    for (const k of [-1, 1]) {
      batch.add(block(c.x + k * s.x / 2, c.y, c.z, 0.08, s.y - TRIM_DROP * 4, s.z, 1), m.hazard, THIN);
      batch.add(block(c.x + k * s.x * 0.3, b.min.y - 0.12, c.z, 0.16, 0.24, s.z), m.dark, THIN);
    }
  },

  balcony: paintBalcony,

  parapet: ({ batch, m }, b) => {
    batch.add(belowCap(b), m.plain, THICK);
    batch.add(band(b, b.max.y - 0.14, b.max.y, 0.05), m.dark, THIN);
  },
};

/** Reverses the triangles of a mirrored shape, so that it is not inside out. */
function flip(geometry: THREE.BufferGeometry): void {
  for (const name of ["position", "normal", "uv"]) {
    const a = geometry.getAttribute(name);
    for (let i = 0; i < a.count; i += 3) {
      for (let k = 0; k < a.itemSize; k++) {
        const held = a.getComponent(i, k);
        a.setComponent(i, k, a.getComponent(i + 2, k));
        a.setComponent(i + 2, k, held);
      }
    }
  }
  geometry.computeVertexNormals();
}

/** A row of shop fronts below the balcony: roller shutters, a door, and a striped awning. */
function paintBalcony({ batch, m }: Brush, b: Box, team: 0 | 1): void {
  const dir = team === 0 ? -1 : 1;
  const face = team === 0 ? b.min.z : b.max.z;
  const at = (fromHome: number): number => (team === 0 ? b.min.x + fromHome : b.max.x - fromHome);
  const on = (x: number, y: number, w: number, h: number, out: number) => block(at(x), y, face + dir * out / 2, w, h, out);

  batch.add(worldBox(b.min, b.max), m.wall, THICK);
  batch.add(band(b, b.max.y - 0.22, b.max.y - TRIM_DROP, 0.06), m.yellow, THIN);
  for (const x of [3, 12.6]) {
    batch.add(on(x, 1.1, 3.2, 2.2, RELIEF), m.dark, THIN);
    for (let y = 0.2; y < 2; y += 0.24) { batch.add(on(x, y, 2.9, 0.17, RELIEF + 0.03), m.plain, { crease: 1 }); }
    batch.add(on(x, 0.06, 2.9, 0.12, RELIEF + 0.05), m.yellow, { crease: 1 });
    for (let i = 0; i < 8; i++) {
      // Above head height, so it may stick out further.
      const stripe = extrude([[0, 0], [0.7, -0.28], [0.7, -0.4], [0, -0.12]], 0.4, 0.01);
      stripe.rotateY(dir < 0 ? Math.PI / 2 : -Math.PI / 2).translate(at(x) + (i - 3.5) * 0.4, 2.66, face);
      batch.add(stripe, i % 2 ? m.white : m.team[team], { outline: 1.5, crease: 1 });
    }
  }
  batch.add(on(5.9, 1.05, 1.1, 2.1, RELIEF), m.team[team], THIN);
  batch.add(on(5.9, 1.55, 0.6, 0.55, RELIEF + 0.03), m.dark, { crease: 1 });
  batch.add(on(5.5, 1, 0.1, 0.1, RELIEF + 0.05), m.yellow, { outline: 1.2 });
}

/** Everything on the outer walls that is not part of the collision map. Drawn for one half and then turned around. */
function paintWalls({ batch, m }: Brush): void {
  for (const team of [0, 1] as const) {
    const matrix = new THREE.Matrix4().makeRotationY(team * Math.PI);
    const add = (g: THREE.BufferGeometry, material: THREE.Material, o: InkOptions = THIN) => batch.add(g, material, { ...o, matrix });
    const west = -ARENA_HALF_X;
    const south = ARENA_HALF_Z;

    // Home wall: a hangar door behind the spawn, with the team colour around it.
    add(block(west, 2.1, 0, RELIEF * 2, 4.2, 8), m.team[team]);
    add(block(west + 0.05, 1.9, 0, RELIEF * 2, 3.8, 7.2), m.dark);
    for (let y = 0.3; y < 3.7; y += 0.42) { add(block(west + 0.07, y, 0, RELIEF * 2, 0.32, 6.9), m.plain, { crease: 1.2 }); }
    add(block(west + 0.1, 0.1, 0, RELIEF * 2, 0.2, 6.8, 1), m.hazard);
    for (const z of [-10.5, 9.5]) {
      add(block(west + 0.05, 3.9, z, 0.1, 1.6, 3.2), m.dark);
      for (const k of [-0.78, 0.78]) { add(block(west + 0.08, 3.9, z + k, 0.1, 1.3, 1.35), m.team[0], { crease: 1.2 }); }
    }

    // Long wall above the balcony: pipes, vents, and lamps, all above head height.
    for (const [y, r] of [[5.45, 0.13], [5.1, 0.09]] as const) {
      add(bar([-21.9, y, south - r - 0.05], [21.9, y, south - r - 0.05], r), m.plain, { outline: 2 });
      for (let x = -20; x <= 20; x += 5) { add(block(x, y, south - r, 0.16, r * 2.9, r * 2.6), m.dark, { outline: 1.4 }); }
    }
    add(bar([-13.2, 0, south - 0.14], [-13.2, 5.1, south - 0.14], 0.1), m.plain, { outline: 1.8 });
    for (const x of [-18.5, 12.5, 17.5]) {
      add(block(x, 4, south - 0.08, 1.7, 1.1, 0.16), m.white);
      for (let i = 0; i < 5; i++) { add(block(x, 3.62 + i * 0.19, south - 0.18, 1.4, 0.09, 0.06), m.dark, { crease: 0.9 }); }
    }
    for (const x of [-15.6, -3, 8, 20.3]) {
      add(block(x, 4.65, south - 0.3, 0.12, 0.12, 0.6), m.dark, { outline: 1.4 });
      add(block(x, 4.55, south - 0.66, 0.5, 0.16, 0.3), m.yellow, { outline: 1.6, crease: 1 });
    }
  }
}

/** Lettering and floor paint. These are flat, so they carry no ink. */
function createDecals(): THREE.Group {
  const root = new THREE.Group();
  const add = (w: number, h: number, texture: THREE.Texture, place: (mesh: THREE.Mesh) => void) => {
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    place(mesh);
    root.add(mesh);
  };
  const letters = { background: "rgba(0,0,0,0)" };
  const number = (team: 0 | 1) => signTexture(team ? "2" : "1", 256, 256, { ...letters, color: team ? "#dc5f14" : "#1b78b4" });
  for (const team of [0, 1] as const) {
    const turn = team * Math.PI;
    const spin = new THREE.Matrix4().makeRotationY(turn);
    const placeAt = (x: number, y: number, z: number, rx: number, ry: number, rz = 0) => (mesh: THREE.Mesh) => {
      mesh.rotation.set(rx, ry, rz, "YXZ");
      mesh.position.set(x, y, z);
      mesh.updateMatrix();
      mesh.applyMatrix4(spin);
    };
    add(2.4, 2.4, number(team), placeAt(-ARENA_HALF_X + 0.02, 4.9, 5.6, 0, Math.PI / 2));
    add(5, 5, number(team), placeAt(-18.6, 0.012, 0, -Math.PI / 2, -Math.PI / 2));
    add(5.2, 1.3, signTexture("WEBLOX", 1024, 256, { ...letters, color: "#5d6680" }), placeAt(3, 4.55, ARENA_HALF_Z - 0.02, 0, Math.PI));
    const arrow = signTexture("▲", 256, 256, { ...letters, color: "#e29a10" });
    for (const x of [-12.5, -10.5]) { add(1.5, 1.5, arrow, placeAt(x, 0.012, 0, -Math.PI / 2, -Math.PI / 2)); }
  }
  return root;
}

/** Lines on the ground that mark the home areas. */
function paintFloor({ batch, m }: Brush): void {
  for (const team of [0, 1] as const) {
    const matrix = new THREE.Matrix4().makeRotationY(team * Math.PI);
    const line = (x: number, z: number, w: number, d: number, material: THREE.Material) =>
      batch.add(block(x, 0.006, z, w, 0.012, d, 1), material, { matrix, shadow: false });
    line(-15.6, 0, 0.22, 7, m.team[team]);
    for (const z of [-3.5, 3.5]) { line(-18.7, z, 6.4, 0.22, m.team[team]); }
    line(-4.35, 0, 0.5, 3, m.hazard);
    for (const z of [4.6, -4.6]) { for (let x = -12.5; x < -1; x += 1.9) { line(x, z, 1.1, 0.13, m.white); } }
    // Drain covers.
    for (const [x, z] of [[-16.5, 9.8], [-10.6, 2.9], [-7.3, -10.6]] as const) {
      line(x, z, 1.1, 0.7, m.dark);
      for (let i = -2; i <= 2; i++) { batch.add(block(x + i * 0.2, 0.02, z, 0.08, 0.016, 0.56), m.plain, { matrix, shadow: false }); }
    }
  }
}

/** Which half a box belongs to. Balconies cross the middle, so their side of the map decides. */
function teamOf(b: Box): 0 | 1 {
  const c = centre(b);
  if (b.kind === "balcony" || Math.abs(c.x) < 0.01) { return c.z > 0 ? 0 : 1; }
  return c.x < 0 ? 0 : 1;
}

export function createArena(): THREE.Group {
  const brush: Brush = { batch: new InkBatch(9, INK.world), m: createMaterials() };
  for (const b of ARENA) { PAINTERS[b.kind](brush, b, teamOf(b)); }
  paintWalls(brush);
  paintFloor(brush);
  const arena = brush.batch.build();
  arena.add(createDecals());
  return arena;
}
