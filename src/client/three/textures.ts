import * as THREE from "three";
import { seededRandom } from "./noise.ts";

const SIZE = 512;
type Paint = (g: CanvasRenderingContext2D, random: () => number) => void;

/** These textures are multiplied with the tones, so white leaves a surface as it is. */
function paint(width: number, height: number, draw: Paint): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, width, height);
  draw(g, seededRandom(21));
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 16;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Wide, faint strokes, as if the surface had been filled in with a brush. */
function strokes(g: CanvasRenderingContext2D, random: () => number, count: number): void {
  for (let i = 0; i < count; i++) {
    g.save();
    g.translate(random() * SIZE, random() * SIZE);
    g.rotate(-0.5);
    g.fillStyle = `rgba(60, 70, 110, ${0.02 + random() * 0.03})`;
    g.fillRect(-150, -14, 120 + random() * 260, 8 + random() * 34);
    g.restore();
  }
}

/** Seams along the tile border, drawn with a slightly unsteady line. */
function seams(g: CanvasRenderingContext2D, color: string, weight: number): void {
  g.fillStyle = color;
  for (let side = 0; side < 4; side++) {
    g.save();
    g.translate(SIZE / 2, SIZE / 2);
    g.rotate((side * Math.PI) / 2);
    g.beginPath();
    g.moveTo(-SIZE / 2, -SIZE / 2);
    for (let x = 0; x <= SIZE; x += 32) { g.lineTo(x - SIZE / 2, -SIZE / 2 + weight + Math.sin(x * 0.05 + side) * weight * 0.35); }
    g.lineTo(SIZE / 2, -SIZE / 2);
    g.fill();
    g.restore();
  }
}

/** Concrete panel with a dark diamond where four corners meet. */
export const panelTexture = (): THREE.CanvasTexture => paint(SIZE, SIZE, (g, random) => {
  strokes(g, random, 14);
  seams(g, "#737a90", 3);
  for (const [x, y] of [[0, 0], [SIZE, 0], [0, SIZE], [SIZE, SIZE]] as const) {
    g.save();
    g.translate(x, y);
    g.rotate(Math.PI / 4);
    g.fillRect(-15, -15, 30, 30);
    g.restore();
  }
});

export const slabTexture = (): THREE.CanvasTexture => paint(SIZE, SIZE, (g, random) => {
  strokes(g, random, 10);
  seams(g, "#9aa1b2", 2.5);
});

/** Diagonal warning stripes. One tile is one metre. */
export const hazardTexture = (): THREE.CanvasTexture => paint(256, 256, (g) => {
  g.fillStyle = "#33313f";
  for (let x = -256; x < 256; x += 128) {
    g.beginPath();
    g.moveTo(x, 256);
    g.lineTo(x + 64, 256);
    g.lineTo(x + 320, 0);
    g.lineTo(x + 256, 0);
    g.fill();
  }
});

/** Rows of windows for the buildings around the arena. One tile is one storey, three metres high. */
export const windowTexture = (): THREE.CanvasTexture => paint(SIZE, SIZE, (g, random) => {
  strokes(g, random, 8);
  seams(g, "#8b93a8", 2);
  for (const x of [70, 300]) {
    g.fillStyle = "#56647f";
    g.fillRect(x - 10, 110, 162, 250);
    g.fillStyle = "#7fb9e6";
    g.fillRect(x, 120, 142, 230);
    g.fillStyle = "#b9e2fb";
    g.beginPath();
    g.moveTo(x + 20, 350);
    g.lineTo(x + 70, 350);
    g.lineTo(x + 142, 190);
    g.lineTo(x + 142, 120);
    g.lineTo(x + 122, 120);
    g.fill();
  }
});

export interface SignStyle { background: string; color: string; border?: string; }

/** Painted lettering on a plate. A transparent background leaves only the letters. */
export function signTexture(text: string, width: number, height: number, style: SignStyle): THREE.CanvasTexture {
  const texture = paint(width, height, (g) => {
    g.clearRect(0, 0, width, height);
    g.fillStyle = style.background;
    g.fillRect(0, 0, width, height);
    if (style.border) {
      g.strokeStyle = style.border;
      g.lineWidth = height * 0.08;
      g.strokeRect(0, 0, width, height);
    }
    g.fillStyle = style.color;
    g.font = `400 ${height * 0.72}px "Black Han Sans", "Apple SD Gothic Neo", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, width / 2, height * 0.54, width * 0.9);
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}
