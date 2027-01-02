import { Button } from "../shared/buttons.ts";

const DEAD_ZONE = 14;
/** A direction counts once it makes up this much of the push, which gives eight equal directions. */
const DIAGONAL = Math.sin(Math.PI / 8);

/** Movement buttons for a stick pushed by this many pixels. Down is positive, as on the screen. */
export function stickButtons(dx: number, dy: number): number {
  const length = Math.hypot(dx, dy);
  if (length < DEAD_ZONE) { return 0; }
  const x = dx / length;
  const y = dy / length;
  return (y < -DIAGONAL ? Button.FORWARD : y > DIAGONAL ? Button.BACK : 0)
    | (x < -DIAGONAL ? Button.LEFT : x > DIAGONAL ? Button.RIGHT : 0);
}
