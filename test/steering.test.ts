import { expect, test } from "vitest";
import { stickButtons } from "../src/client/steering.ts";
import { Button } from "../src/shared/buttons.ts";

test("the stick gives eight directions and ignores a resting thumb", () => {
  expect(stickButtons(5, -5)).toBe(0);
  expect(stickButtons(3, -40)).toBe(Button.FORWARD);
  expect(stickButtons(40, -40)).toBe(Button.FORWARD | Button.RIGHT);
  expect(stickButtons(-40, 2)).toBe(Button.LEFT);
  expect(stickButtons(-30, 35)).toBe(Button.BACK | Button.LEFT);
});
