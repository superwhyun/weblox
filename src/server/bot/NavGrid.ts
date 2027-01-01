import type { Box } from "../../shared/arena.ts";
import { STEP_HEIGHT } from "../../shared/constants.ts";
import type { Vec3 } from "../../shared/vec.ts";

const CELL = 0.5;
/** Slightly wider than a player, so that paths do not scrape along walls. */
const CLEARANCE = 0.5;
const MAX_DROP = 3;
const SNAP_CELLS = 4;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/**
 * Walkable map for the bot: the height of the ground in each cell.
 * This works because every box in the arena is solid all the way down.
 */
export class NavGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly heights: Float64Array;

  constructor(boxes: readonly Box[], private readonly halfX: number, private readonly halfZ: number) {
    this.cols = Math.round((halfX * 2) / CELL);
    this.rows = Math.round((halfZ * 2) / CELL);
    this.heights = new Float64Array(this.cols * this.rows);
    for (let i = 0; i < this.heights.length; i++) {
      const { x, z } = this.centre(i);
      const under = boxes.filter((b) => x + CLEARANCE > b.min.x && x - CLEARANCE < b.max.x
        && z + CLEARANCE > b.min.z && z - CLEARANCE < b.max.z);
      this.heights[i] = Math.max(...under.map((b) => b.max.y));
    }
  }

  /**
   * Points from `from` to `to`. When `to` cannot be walked to, such as the top of a crate,
   * the path ends at the closest place that can. Null only when `from` is off the map.
   */
  findPath(from: Vec3, to: Vec3): Vec3[] | null {
    const start = this.nearest(from);
    if (start === -1) { return null; }
    const goal = this.nearest(to);
    const cameFrom = new Int32Array(this.heights.length).fill(-1);
    cameFrom[start] = start;
    const queue = [start];
    for (let head = 0; head < queue.length && (goal === -1 || cameFrom[goal] === -1); head++) {
      const cell = queue[head]!;
      for (const [dx, dz] of NEIGHBOURS) {
        const next = this.step(cell, dx, dz);
        if (next === -1 || cameFrom[next] !== -1) { continue; }
        cameFrom[next] = cell;
        queue.push(next);
      }
    }
    const end = goal !== -1 && cameFrom[goal] !== -1 ? goal : this.closestTo(to, queue);
    const path = [this.centre(end)];
    for (let cell = end; cell !== start; cell = cameFrom[cell]!) { path.push(this.centre(cameFrom[cell]!)); }
    return path.reverse();
  }

  private closestTo(p: Vec3, cells: readonly number[]): number {
    const gap = (cell: number): number => { const c = this.centre(cell); return Math.hypot(c.x - p.x, c.z - p.z); };
    return cells.reduce((best, cell) => (gap(cell) < gap(best) ? cell : best));
  }

  /** The furthest point on the path that can be walked to in a straight line. */
  shortcut(from: Vec3, path: readonly Vec3[]): Vec3 | null {
    for (let i = path.length - 1; i > 0; i--) {
      if (this.straight(from, path[i]!)) { return path[i]!; }
    }
    return path[Math.min(1, path.length - 1)] ?? null;
  }

  private straight(from: Vec3, to: Vec3): boolean {
    const samples = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / (CELL / 2));
    let cell = this.nearest(from);
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const next = this.cellAt(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
      if (next === -1 || cell === -1 || !this.passable(cell, next)) { return false; }
      cell = next;
    }
    return true;
  }

  private passable(a: number, b: number): boolean {
    const rise = this.heights[b]! - this.heights[a]!;
    return rise <= STEP_HEIGHT && rise >= -MAX_DROP;
  }

  /** The neighbouring cell, or -1 when it cannot be entered. Diagonals may not cut corners. */
  private step(cell: number, dx: number, dz: number): number {
    const col = (cell % this.cols) + dx;
    const row = Math.floor(cell / this.cols) + dz;
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) { return -1; }
    const next = row * this.cols + col;
    if (!this.passable(cell, next)) { return -1; }
    if (dx !== 0 && dz !== 0 && (!this.passable(cell, cell + dx) || !this.passable(cell, cell + dz * this.cols))) { return -1; }
    return next;
  }

  /** Closest cell to a position that someone standing there could be walking on. */
  private nearest(p: Vec3): number {
    let best = -1;
    let bestDistance = Infinity;
    for (let dz = -SNAP_CELLS; dz <= SNAP_CELLS; dz++) {
      for (let dx = -SNAP_CELLS; dx <= SNAP_CELLS; dx++) {
        const cell = this.cellAt(p.x + dx * CELL, p.z + dz * CELL);
        if (cell === -1 || this.heights[cell]! > p.y + STEP_HEIGHT) { continue; }
        const c = this.centre(cell);
        const d = Math.hypot(c.x - p.x, c.z - p.z) + Math.abs(c.y - p.y);
        if (d < bestDistance) { best = cell; bestDistance = d; }
      }
    }
    return best;
  }

  private cellAt(x: number, z: number): number {
    const col = Math.floor((x + this.halfX) / CELL);
    const row = Math.floor((z + this.halfZ) / CELL);
    return col < 0 || row < 0 || col >= this.cols || row >= this.rows ? -1 : row * this.cols + col;
  }

  private centre(cell: number): Vec3 {
    return {
      x: ((cell % this.cols) + 0.5) * CELL - this.halfX,
      y: this.heights[cell] ?? 0,
      z: (Math.floor(cell / this.cols) + 0.5) * CELL - this.halfZ,
    };
  }
}
