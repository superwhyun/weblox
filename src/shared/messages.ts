import type { RatingMessage } from "./accounts.ts";
import type { Vec3 } from "./vec.ts";

/** Server-to-client events that are not part of the synchronised state. */
export interface ServerMessages {
  /** Another player fired. */
  shot: { by: string; slot: number; from: Vec3; to: Vec3 };
  /** You damaged your opponent. */
  hit: { damage: number; head: boolean; killed: boolean; at: Vec3 };
  /** You were damaged, from this world position. */
  hurt: { damage: number; from: Vec3 };
  explosion: { at: Vec3 };
  /** A match between two people was decided. */
  rating: RatingMessage;
}
