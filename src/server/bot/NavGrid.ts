import type { Box } from "../../shared/arena.ts";
import { overlapsAny } from "../../shared/collision.ts";
import { STAND_HEIGHT, STEP_HEIGHT } from "../../shared/constants.ts";
import type { Vec3 } from "../../shared/vec.ts";

const CELL = 0.5;
/** Slightly wider than a player, so that paths do not scrape along walls. */
const CLEARANCE = 0.5;
/** A surface holds a player only when this much of them is over it. */
const SUPPORT = 0.25;
/** Player width used when testing whether a straight line is free. */
const SWEEP = 0.38;
const MAX_DROP = 3.2;
const SNAP_CELLS = 4;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

interface Spot extends Vec3 { cell: number; }

/**
 * Walkable map for the bot. Each grid cell lists every surface someone could stand on there,
 * so a bridge and the ground below it are two separate spots.
 */
export class NavGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly spots: Spot[] = [];
  /** Spot indices per cell. */
  private readonly cells: number[][];
  /** Height of every surface per cell, including ones without room to stand. */
  private readonly surfaces: number[][] = [];
  private readonly links: number[][];

  constructor(private readonly boxes: readonly Box[], private readonly halfX: number, private readonly halfZ: number) {
    this.cols = Math.round((halfX * 2) / CELL);
    this.rows = Math.round((halfZ * 2) / CELL);
    this.cells = Array.from({ length: this.cols * this.rows }, (_, cell) => this.standingSpots(cell));
    this.links = this.spots.map((spot) => this.neighboursOf(spot));
  }

  /**
   * Points from `from` to `to`. When `to` cannot be walked to, such as the top of a crate,
   * the path ends at the closest place that can. Null only when `from` is off the map.
   */
  findPath(from: Vec3, to: Vec3): Vec3[] | null {
    const start = this.nearest(from);
    if (start === -1) { return null; }
    const goal = this.nearest(to);
    const cameFrom = new Int32Array(this.spots.length).fill(-1);
    cameFrom[start] = start;
    const queue = [start];
    for (let head = 0; head < queue.length && (goal === -1 || cameFrom[goal] === -1); head++) {
      for (const next of this.links[queue[head]!]!) {
        if (cameFrom[next] !== -1) { continue; }
        cameFrom[next] = queue[head]!;
        queue.push(next);
      }
    }
    const end = goal !== -1 && cameFrom[goal] !== -1 ? goal : this.closestTo(to, queue);
    const path = [this.pointOf(end)];
    for (let spot = end; spot !== start; spot = cameFrom[spot]!) { path.push(this.pointOf(cameFrom[spot]!)); }
    return path.reverse();
  }

  /** The furthest point on the path that can be walked to in a straight line. */
  shortcut(from: Vec3, path: readonly Vec3[]): Vec3 | null {
    for (let i = path.length - 1; i > 0; i--) {
      if (this.straight(from, path[i]!)) { return path[i]!; }
    }
    return path[Math.min(1, path.length - 1)] ?? null;
  }

  private standingSpots(cell: number): number[] {
    const x = ((cell % this.cols) + 0.5) * CELL - this.halfX;
    const z = (Math.floor(cell / this.cols) + 0.5) * CELL - this.halfZ;
    const under = this.boxes.filter((b) => x + SUPPORT > b.min.x && x - SUPPORT < b.max.x
      && z + SUPPORT > b.min.z && z - SUPPORT < b.max.z);
    this.surfaces[cell] = [...new Set(under.map((b) => b.max.y))];
    const heights = this.surfaces[cell].filter((y) => this.isFree({ x, y, z }, CLEARANCE));
    return heights.map((y) => this.spots.push({ x, y, z, cell }) - 1);
  }

  /** Room for a standing player. Anything low enough to step onto does not count as an obstacle. */
  private isFree(p: Vec3, half: number): boolean {
    return !overlapsAny({ x: p.x, y: p.y + STEP_HEIGHT, z: p.z }, half, STAND_HEIGHT - STEP_HEIGHT, this.boxes);
  }

  /** Spots one cell away that can be stepped up to or dropped onto. Diagonals may not cut corners. */
  private neighboursOf(spot: Spot): number[] {
    const col = spot.cell % this.cols;
    const row = Math.floor(spot.cell / this.cols);
    const reach = (dx: number, dz: number): number => {
      const inside = col + dx >= 0 && col + dx < this.cols && row + dz >= 0 && row + dz < this.rows;
      return inside ? this.surfaceFrom(spot.y, (row + dz) * this.cols + col + dx) : -1;
    };
    return NEIGHBOURS
      .filter(([dx, dz]) => dx === 0 || dz === 0 || (reach(dx, 0) !== -1 && reach(0, dz) !== -1))
      .map(([dx, dz]) => reach(dx, dz))
      .filter((next) => next !== -1);
  }

  /** The spot someone at height `y` ends up on when entering a cell, or -1 if they cannot. */
  private surfaceFrom(y: number, cell: number): number {
    // Only the highest surface within reach counts. Nobody falls through a floor to the one below.
    const top = Math.max(...(this.surfaces[cell] ?? []).filter((h) => h <= y + STEP_HEIGHT));
    if (top < y - MAX_DROP) { return -1; }
    return this.cells[cell]?.find((i) => this.spots[i]!.y === top) ?? -1;
  }

  private closestTo(p: Vec3, candidates: readonly number[]): number {
    const gap = (i: number): number => {
      const s = this.spots[i]!;
      return Math.hypot(s.x - p.x, s.z - p.z) + Math.abs(s.y - p.y) * 0.5;
    };
    return candidates.reduce((best, i) => (gap(i) < gap(best) ? i : best));
  }

  private straight(from: Vec3, to: Vec3): boolean {
    const samples = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / (CELL / 2));
    let spot = this.nearest(from);
    for (let i = 1; i <= samples && spot !== -1; i++) {
      const t = i / samples;
      const x = from.x + (to.x - from.x) * t;
      const z = from.z + (to.z - from.z) * t;
      spot = this.surfaceFrom(this.spots[spot]!.y, this.cellAt(x, z));
      if (spot !== -1 && !this.isFree({ x, y: this.spots[spot]!.y, z }, SWEEP)) { return false; }
    }
    // The line must also end on the right level, not below a bridge.
    return spot !== -1 && Math.abs(this.spots[spot]!.y - to.y) <= STEP_HEIGHT;
  }

  /** Closest spot to a position, preferring one with nothing in between, such as a low wall. */
  private nearest(p: Vec3): number {
    const near: { spot: number; distance: number }[] = [];
    for (let dz = -SNAP_CELLS; dz <= SNAP_CELLS; dz++) {
      for (let dx = -SNAP_CELLS; dx <= SNAP_CELLS; dx++) {
        for (const i of this.cells[this.cellAt(p.x + dx * CELL, p.z + dz * CELL)] ?? []) {
          const s = this.spots[i]!;
          if (s.y > p.y + STEP_HEIGHT) { continue; }
          near.push({ spot: i, distance: Math.hypot(s.x - p.x, s.z - p.z) + Math.abs(s.y - p.y) });
        }
      }
    }
    near.sort((a, b) => a.distance - b.distance);
    return (near.find(({ spot }) => this.isOpenTo(p, this.spots[spot]!)) ?? near[0])?.spot ?? -1;
  }

  private isOpenTo(p: Vec3, s: Vec3): boolean {
    const y = Math.max(p.y, s.y);
    return [0.25, 0.5, 0.75].every((t) =>
      this.isFree({ x: p.x + (s.x - p.x) * t, y, z: p.z + (s.z - p.z) * t }, SUPPORT));
  }

  private cellAt(x: number, z: number): number {
    const col = Math.floor((x + this.halfX) / CELL);
    const row = Math.floor((z + this.halfZ) / CELL);
    return col < 0 || row < 0 || col >= this.cols || row >= this.rows ? -1 : row * this.cols + col;
  }

  private pointOf(spot: number): Vec3 {
    const { x, y, z } = this.spots[spot]!;
    return { x, y, z };
  }
}
