import type { RatingMessage } from "./accounts.ts";
import type { Vec3 } from "./vec.ts";

/** Server-to-client events that are not part of the synchronised state. */
export interface ServerMessages {
  /** Another player fired. A shotgun has one end point per pellet. */
  shot: { by: string; arm: number; from: Vec3; to: Vec3[] };
  /** You damaged your opponent. `damage` is the HP really lost, which a kill cuts short. */
  hit: { damage: number; head: boolean; killed: boolean; at: Vec3 };
  /** You were damaged, from this world position. */
  hurt: { damage: number; from: Vec3 };
  /** Somebody was killed by the opponent, with this weapon. */
  kill: { by: string; arm: number; at: Vec3; head: boolean };
  explosion: { at: Vec3; radius: number };
  /** A match was decided that counts for the ranking or for rewards. */
  rating: RatingMessage;
}
