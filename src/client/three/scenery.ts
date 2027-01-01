import * as THREE from "three";
import { ARENA_HALF_X, ARENA_HALF_Z } from "../../shared/arena.ts";
import { bar, block } from "./geometry.ts";
import { InkBatch, type InkOptions } from "./InkBatch.ts";
import { seededRandom } from "./noise.ts";
import { INK, type RampName } from "./palette.ts";
import { panelTexture, signTexture, windowTexture } from "./textures.ts";
import { toonMaterial } from "./toon.ts";

const NEAR_INK: InkOptions = { outline: 2.2, crease: 1.4, color: "#43536f", shadow: false };
const FAR_INK: InkOptions = { outline: 1.8, crease: 1.2, color: INK.far, shadow: false };
const STOREY = 3;

/** The city around the arena. Nobody can go there, so none of it affects play. */
export function createScenery(): THREE.Group {
  const random = seededRandom(33);
  const batch = new InkBatch(26, INK.far);
  const windows = windowTexture();
  const panel = panelTexture();
  const hazed = (name: RampName, haze: number, map?: THREE.Texture) =>
    toonMaterial(name, { haze, brush: 0.05, brushScale: 0.3, ...(map ? { map } : {}) });
  const near = { windows: hazed("wall", 0.1, windows), panel: hazed("wall", 0.1, panel), dark: hazed("dark", 0.15), yellow: hazed("yellow", 0.05), orange: hazed("orange", 0.08), blue: hazed("blue", 0.05) };
  const far = { windows: hazed("wall", 0.42, windows), panel: hazed("wall", 0.42, panel), dark: hazed("dark", 0.45) };

  const building = (x: number, z: number, w: number, d: number, storeys: number, look: typeof near | typeof far, ink: InkOptions) => {
    const h = storeys * STOREY;
    batch.add(block(x, h / 2, z, w, h, d, STOREY), random() > 0.3 ? look.windows : look.panel, ink);
    batch.add(block(x, h + 0.2, z, w + 0.5, 0.5, d + 0.5), look.dark, ink);
    const roof = random();
    if (roof < 0.35) { waterTank(x + (random() - 0.5) * w * 0.4, h + 0.4, z, look, ink); }
    else if (roof < 0.7) { batch.add(block(x - w * 0.2, h + 1.3, z, w * 0.35, 1.9, d * 0.4), look.panel, ink); }
    else { batch.add(bar([x, h, z], [x, h + 5, z], 0.12, 6), look.dark, { ...ink, crease: 0 }); }
  };
  const waterTank = (x: number, y: number, z: number, look: typeof near | typeof far, ink: InkOptions) => {
    for (const a of [-0.9, 0.9]) { for (const b of [-0.9, 0.9]) { batch.add(bar([x + a, y, z + b], [x + a, y + 1.6, z + b], 0.1, 6), look.dark, { ...ink, crease: 0 }); } }
    batch.add(bar([x, y + 1.6, z], [x, y + 4.2, z], 1.5, 14), look.panel, ink);
    batch.add(new THREE.ConeGeometry(1.75, 1.1, 14).translate(x, y + 4.75, z), look.dark, ink);
  };

  // Two rings of buildings, with gaps that leave room for sky.
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2 + random() * 0.12;
    building(Math.cos(a) * 41, Math.sin(a) * 33, 7 + random() * 5, 7 + random() * 4, 3 + Math.floor(random() * 3), near, NEAR_INK);
  }
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2 + random() * 0.1;
    building(Math.cos(a) * 78, Math.sin(a) * 70, 9 + random() * 9, 9 + random() * 6, 5 + Math.floor(random() * 7), far, FAR_INK);
  }
  plantTrees(batch, random);
  raiseCrane(batch, near);

  // Streets, seen only from the menu camera.
  batch.add(block(0, -1.6, 0, 400, 1, 400, 400), hazed("floor", 0.12), { shadow: false });
  const city = batch.build();
  city.add(billboard(31, 7.5, 19, near.dark), billboard(-31, 7.5, -19, near.dark));
  return city;
}

/** Trees right behind the walls, so that only the crowns show from inside. */
function plantTrees(batch: InkBatch, random: () => number): void {
  const leaf = toonMaterial("leaf", { brush: 0.18, brushScale: 1.1 });
  const trunk = toonMaterial("trunk", { brush: 0.1 });
  const ink: InkOptions = { outline: 3, color: INK.leaf, shadow: false };
  const spots: [number, number][] = [];
  for (const x of [-19, -12.5, -4, 6.5, 14, 20]) { spots.push([x, ARENA_HALF_Z + 4], [-x, -ARENA_HALF_Z - 4]); }
  for (const z of [-11, 8.5]) { spots.push([-ARENA_HALF_X - 4, z], [ARENA_HALF_X + 4, -z]); }
  for (const [x, z] of spots) {
    const height = 6.2 + random() * 1.8;
    batch.add(bar([x, 0, z], [x, height, z], 0.35, 8), trunk, ink);
    for (let i = 0; i < 5; i++) {
      const r = 1.15 + random() * 0.75;
      const a = (i / 5) * Math.PI * 2 + random();
      const crown = new THREE.IcosahedronGeometry(r, 3).scale(1, 0.88, 1);
      batch.add(crown.translate(x + Math.cos(a) * 1.25, height + 0.2 + random() * 1.5, z + Math.sin(a) * 1.1), leaf, ink);
    }
    batch.add(new THREE.IcosahedronGeometry(1.7, 3).translate(x, height + 1.7, z), leaf, ink);
  }
}

/** A construction crane as a landmark, visible from most of the map. */
function raiseCrane(batch: InkBatch, look: { yellow: THREE.Material; dark: THREE.Material; panel: THREE.Material }): void {
  const [x, z, top] = [-27, 27, 25];
  const ink: InkOptions = { outline: 1.8, color: "#4b3a1c", shadow: false };
  const beam = (a: [number, number, number], b: [number, number, number], r = 0.14) => batch.add(bar(a, b, r, 6), look.yellow, ink);
  for (const dx of [-0.8, 0.8]) { for (const dz of [-0.8, 0.8]) { beam([x + dx, 0, z + dz], [x + dx, top, z + dz]); } }
  for (let y = 0; y < top; y += 2) {
    const s = (y / 2) % 2 ? 1 : -1;
    beam([x - 0.8 * s, y, z - 0.8], [x + 0.8 * s, y + 2, z - 0.8], 0.08);
    beam([x - 0.8, y, z - 0.8 * s], [x - 0.8, y + 2, z + 0.8 * s], 0.08);
  }
  // The arm reaches along the side of the arena.
  for (const [dy, dz] of [[0, -0.7], [0, 0.7], [1.3, 0]] as const) { beam([x - 8, top + dy, z + dz], [x + 30, top + dy, z + dz]); }
  for (let i = -8; i < 30; i += 2) {
    beam([x + i, top, z - 0.7], [x + i + 1, top + 1.3, z], 0.07);
    beam([x + i + 1, top + 1.3, z], [x + i + 2, top, z - 0.7], 0.07);
  }
  batch.add(block(x - 7, top - 0.9, z, 3, 2, 1.8), look.dark, ink);
  batch.add(block(x + 1.6, top - 0.9, z, 1.6, 1.9, 1.6), look.panel, ink);
  batch.add(bar([x + 22, top, z], [x + 22, top - 7, z], 0.05, 5), look.dark, { ...ink, outline: 1.2 });
  batch.add(block(x + 22, top - 7.6, z, 2.4, 1.2, 1.2), look.yellow, ink);
}

function billboard(x: number, y: number, z: number, frame: THREE.Material): THREE.Group {
  const batch = new InkBatch(20, INK.world);
  const ink: InkOptions = { outline: 2.2, crease: 1.3, shadow: false };
  batch.add(block(0, 2.5, -0.2, 11, 5, 0.3), frame, ink);
  for (const k of [-3.6, 3.6]) { batch.add(bar([k, -y, -0.3], [k, 0.2, -0.3], 0.2, 8), frame, ink); }
  const board = batch.build();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 4.5), new THREE.MeshBasicMaterial({
    map: signTexture("WEBLOX", 1024, 440, { background: "#ffc928", color: "#262a3a", border: "#ff8a24" }),
  }));
  face.position.set(0, 2.5, 0);
  board.add(face);
  board.position.set(x, y, z);
  board.lookAt(0, y, 0);
  return board;
}
