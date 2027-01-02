import { expect, test } from "vitest";
import { edgePush, stickButtons } from "../src/client/steering.ts";
import { Button } from "../src/shared/buttons.ts";

test("the view keeps turning only while the cursor is near an edge", () => {
  expect(edgePush(500, 1000)).toBe(0);
  expect(edgePush(100, 1000)).toBe(0);
  expect(edgePush(0, 1000)).toBe(-1);
  expect(edgePush(999, 1000)).toBe(1);
  expect(edgePush(1200, 1000)).toBe(1);
  expect(edgePush(970, 1000)).toBeGreaterThan(0);
  expect(edgePush(970, 1000)).toBeLessThan(edgePush(990, 1000));
});

test("the stick gives eight directions and ignores a resting thumb", () => {
  expect(stickButtons(5, -5)).toBe(0);
  expect(stickButtons(3, -40)).toBe(Button.FORWARD);
  expect(stickButtons(40, -40)).toBe(Button.FORWARD | Button.RIGHT);
  expect(stickButtons(-40, 2)).toBe(Button.LEFT);
  expect(stickButtons(-30, 35)).toBe(Button.BACK | Button.LEFT);
});
