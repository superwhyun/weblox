import { Button } from "../shared/buttons.ts";

/** Share of the screen at each edge where a resting cursor keeps the view turning. */
const EDGE = 0.08;
const DEAD_ZONE = 14;
/** A direction counts once it makes up this much of the push, which gives eight equal directions. */
const DIAGONAL = Math.sin(Math.PI / 8);

/** How hard a cursor at `at` pushes against the edges of a screen `size` wide: -1 to 1, and 0 away from them. */
export function edgePush(at: number, size: number): number {
  const zone = size * EDGE;
  const depth = Math.min(1, Math.max(zone - at, at - (size - 1 - zone), 0) / zone);
  return (at < size / 2 ? -1 : 1) * depth ** 2 || 0;
}

/** Movement buttons for a stick pushed by this many pixels. Down is positive, as on the screen. */
export function stickButtons(dx: number, dy: number): number {
  const length = Math.hypot(dx, dy);
  if (length < DEAD_ZONE) { return 0; }
  const x = dx / length;
  const y = dy / length;
  return (y < -DIAGONAL ? Button.FORWARD : y > DIAGONAL ? Button.BACK : 0)
    | (x < -DIAGONAL ? Button.LEFT : x > DIAGONAL ? Button.RIGHT : 0);
}
