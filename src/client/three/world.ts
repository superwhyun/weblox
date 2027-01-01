import * as THREE from "three";
import { ARENA, type Box } from "../../shared/arena.ts";
import { PALETTE } from "./palette.ts";

/** A plain tile with a darker edge. It gives flat surfaces a sense of scale and speed. */
function tileTexture(base: number, edge: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  g.fillStyle = `#${base.toString(16).padStart(6, "0")}`;
  g.fillRect(0, 0, size, size);
  g.strokeStyle = `#${edge.toString(16).padStart(6, "0")}`;
  g.lineWidth = 5;
  g.strokeRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Box geometry whose texture repeats every two metres on every face. */
function tiledGeometry(x: number, y: number, z: number): THREE.BoxGeometry {
  const geometry = new THREE.BoxGeometry(x, y, z);
  const uv = geometry.attributes.uv!;
  const faces: [number, number][] = [[z, y], [z, y], [x, z], [x, z], [x, y], [x, y]];
  faces.forEach(([u, v], face) => {
    for (let i = face * 4; i < face * 4 + 4; i++) { uv.setXY(i, (uv.getX(i) * u) / 2, (uv.getY(i) * v) / 2); }
  });
  return geometry;
}

export function createWorld(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.sky);
  scene.fog = new THREE.Fog(PALETTE.fog, 35, 95);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9a98a, 1.7));

  const sun = new THREE.DirectionalLight(0xfff0d0, 2.6);
  sun.position.set(14, 26, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -27, right: 27, top: 24, bottom: -24, near: 1, far: 70 });
  scene.add(sun);

  const material = (base: number, edge: number) =>
    new THREE.MeshLambertMaterial({ map: tileTexture(base, edge) });
  const floor = material(PALETTE.floor, PALETTE.line);
  const cream = material(PALETTE.cream, PALETTE.line);
  const deck = material(0xf3d79a, 0xcfa85e);
  const sunny = material(PALETTE.sun, 0xd29a1c);
  // Each half has its own colour, so players always know which side they are on.
  const sides = [
    { main: material(PALETTE.teal, PALETTE.tealDark), dark: material(PALETTE.tealDark, 0x175b5f) },
    { main: material(PALETTE.coral, PALETTE.coralDark), dark: material(PALETTE.coralDark, 0x96331f) },
  ];
  const pick = (b: Box): THREE.Material => {
    const cx = (b.min.x + b.max.x) / 2;
    const side = sides[cx < 0 ? 0 : 1]!;
    switch (b.kind) {
      case "floor": return floor;
      case "pillar": return sunny;
      case "platform": return deck;
      case "crate": return side.dark;
      case "cover": return side.main;
      case "wall": return Math.abs(cx) < 1 ? cream : side.main;
    }
  };

  for (const b of ARENA) {
    const size = { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z };
    const mesh = new THREE.Mesh(tiledGeometry(size.x, size.y, size.z), pick(b));
    mesh.position.set(b.min.x + size.x / 2, b.min.y + size.y / 2, b.min.z + size.z / 2);
    mesh.castShadow = b.kind !== "floor" && b.kind !== "wall";
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  return scene;
}
