import type { RatingMessage } from "./accounts.ts";
import type { Vec3 } from "./vec.ts";

/** Server-to-client events that are not part of the synchronised state. */
export interface ServerMessages {
  /** Another player fired. A shotgun has one end point per pellet. */
  shot: { by: string; arm: number; from: Vec3; to: Vec3[] };
  /** You damaged your opponent. `damage` is the HP really lost, which a kill cuts short, and `blocked` is what a shield took. */
  hit: { damage: number; blocked: number; /** That was the end of the shield. */ broke: boolean; head: boolean; killed: boolean; at: Vec3 };
  /** You or your shield were damaged, from this world position. */
  hurt: { damage: number; blocked: number; broke: boolean; from: Vec3 };
  explosion: { at: Vec3; radius: number };
  /** A match was decided that counts for the ranking or for rewards. */
  rating: RatingMessage;
}
