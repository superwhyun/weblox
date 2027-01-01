import { existsSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { ATTACK_CUES, CUES, RELOAD_CUES } from "../src/client/audio/cues.ts";
import { brightnessAt, echoAt, loudnessAt } from "../src/client/audio/space.ts";
import { WEAPONS } from "../src/shared/weapons.ts";

const SAMPLES = new URL("../src/client/audio/samples/", import.meta.url);
const takes = Object.values(CUES).flatMap((cue) => [...cue.takes]);

test("every sound has its recordings, and no recording is left over", () => {
  expect(takes.filter((take) => !existsSync(new URL(`${take}.mp3`, SAMPLES)))).toEqual([]);
  expect(readdirSync(SAMPLES).filter((f) => f.endsWith(".mp3")).sort()).toEqual(takes.map((take) => `${take}.mp3`).sort());
});

test("each weapon attacks with a sound of its own", () => {
  const attacking = WEAPONS.flatMap((w, arm) => (["gun", "melee", "rocket"].includes(w.kind) ? [arm] : []));
  const cues = attacking.map((arm) => ATTACK_CUES[arm]);
  expect(cues).not.toContain(undefined);
  expect(new Set(cues).size).toBe(attacking.length);
});

test("each weapon that reloads has a reload sound", () => {
  const reloading = WEAPONS.flatMap((w, arm) => (w.reloadTicks > 0 ? [arm] : []));
  expect(reloading.filter((arm) => !RELOAD_CUES[arm])).toEqual([]);
});

test("distance makes a sound quieter, duller, and more echoing, but never silent", () => {
  expect(loudnessAt(0)).toBe(1);
  expect(loudnessAt(10)).toBeGreaterThan(loudnessAt(30));
  expect(loudnessAt(500)).toBeGreaterThan(0.1);
  expect(brightnessAt(5)).toBeGreaterThan(brightnessAt(40));
  expect(echoAt(0.2, 40)).toBeGreaterThan(echoAt(0.2, 5));
});
