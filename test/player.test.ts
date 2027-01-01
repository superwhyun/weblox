import { describe, expect, test } from "vitest";
import { ARENA, SPAWNS } from "../src/shared/arena.ts";
import { Button } from "../src/shared/buttons.ts";
import { overlapsAny } from "../src/shared/collision.ts";
import { CROUCH_HEIGHT, PLAYER_HALF_WIDTH, SLIDE_SPEED, STAND_HEIGHT, WALK_SPEED } from "../src/shared/constants.ts";
import { SIM_FIELDS, stepPlayer, type Command, type SimState } from "../src/shared/player.ts";
import { Arm, Slot, WEAPONS } from "../src/shared/weapons.ts";
import { command, DT, FLOOR, makeBox, makePlayer } from "./helpers.ts";

const run = (s: SimState, cmd: Command, ticks: number, boxes = [FLOOR]) => {
  const actions = [];
  for (let i = 0; i < ticks; i++) { const a = stepPlayer(s, cmd, DT, boxes); if (a) { actions.push(a); } }
  return actions;
};
const speed = (s: SimState) => Math.hypot(s.vx, s.vz);

describe("movement", () => {
  test("walking forward at yaw 0 heads along -Z at walk speed", () => {
    const s = makePlayer();
    run(s, command({ buttons: Button.FORWARD }), 60);
    expect(speed(s)).toBeCloseTo(WALK_SPEED, 5);
    expect(s.z).toBeLessThan(-6);
    expect(s.x).toBeCloseTo(0, 5);
  });

  test("diagonal movement is not faster", () => {
    const s = makePlayer();
    run(s, command({ buttons: Button.FORWARD | Button.RIGHT }), 60);
    expect(speed(s)).toBeCloseTo(WALK_SPEED, 5);
  });

  test("a wall stops the body at its face and lets it slide along", () => {
    const s = makePlayer();
    run(s, command({ buttons: Button.FORWARD | Button.RIGHT }), 60, [FLOOR, makeBox(-20, 0, -3, 20, 4, -2)]);
    expect(s.z).toBeCloseTo(-2 + PLAYER_HALF_WIDTH, 5);
    expect(s.x).toBeGreaterThan(3);
  });

  test("a low step is climbed without jumping, a tall one is not", () => {
    const low = makePlayer();
    run(low, command({ buttons: Button.FORWARD }), 40, [FLOOR, makeBox(-5, 0, -20, 5, 0.5, -2)]);
    expect(low.y).toBeCloseTo(0.5, 5);
    const tall = makePlayer();
    run(tall, command({ buttons: Button.FORWARD }), 40, [FLOOR, makeBox(-5, 0, -20, 5, 1.2, -2)]);
    expect(tall.y).toBeCloseTo(0, 5);
  });

  test("a jump clears a 1.2 m crate and lands again", () => {
    const s = makePlayer();
    let peak = 0;
    stepPlayer(s, command({ buttons: Button.JUMP }), DT, [FLOOR]);
    for (let i = 0; i < 60; i++) { stepPlayer(s, command(), DT, [FLOOR]); peak = Math.max(peak, s.y); }
    expect(peak).toBeGreaterThan(1.25);
    expect(s.grounded).toBe(true);
    expect(s.y).toBeCloseTo(0, 5);
  });

  test("frozen players stay put, dead players do nothing", () => {
    const frozen = makePlayer({ frozen: true });
    expect(run(frozen, command({ buttons: Button.FORWARD | Button.FIRE }), 30)).toHaveLength(0);
    expect(frozen.z).toBe(0);
    const dead = makePlayer({ alive: false });
    expect(run(dead, command({ buttons: Button.FORWARD | Button.FIRE }), 30)).toHaveLength(0);
    expect(dead.z).toBe(0);
  });
});

describe("slide", () => {
  const sliding = () => {
    const s = makePlayer();
    run(s, command({ buttons: Button.FORWARD }), 30);
    stepPlayer(s, command({ buttons: Button.FORWARD | Button.SLIDE }), DT, [FLOOR]);
    return s;
  };

  test("boosts speed and lowers the body", () => {
    const s = sliding();
    expect(speed(s)).toBeGreaterThan(SLIDE_SPEED * 0.95);
    expect(s.height).toBe(CROUCH_HEIGHT);
  });

  test("holding the key gives one slide, not a chain", () => {
    const s = sliding();
    run(s, command({ buttons: Button.FORWARD | Button.SLIDE }), 180);
    expect(s.slideTicks).toBe(0);
    expect(speed(s)).toBeLessThan(WALK_SPEED);
  });

  test("jumping out keeps the momentum", () => {
    const s = sliding();
    stepPlayer(s, command({ buttons: Button.FORWARD | Button.SLIDE | Button.JUMP }), DT, [FLOOR]);
    run(s, command({ buttons: Button.FORWARD }), 15);
    expect(s.grounded).toBe(false);
    expect(speed(s)).toBeGreaterThan(WALK_SPEED * 1.5);
  });

  test("does not start from standstill", () => {
    const s = makePlayer();
    run(s, command({ buttons: Button.SLIDE }), 5);
    expect(s.slideTicks).toBe(0);
    expect(s.height).toBe(CROUCH_HEIGHT);
  });

  test("stays low under a ceiling until there is room to stand", () => {
    const roof = makeBox(-5, 1.3, -5, 5, 2, 5);
    const s = makePlayer({ height: CROUCH_HEIGHT });
    run(s, command(), 10, [FLOOR, roof]);
    expect(s.height).toBe(CROUCH_HEIGHT);
    run(s, command(), 1, [FLOOR]);
    expect(s.height).toBe(STAND_HEIGHT);
  });
});

describe("weapons", () => {
  const fire = command({ buttons: Button.FIRE });

  test("the rifle fires at its rate, then reloads by itself when empty", () => {
    const s = makePlayer();
    const rifle = WEAPONS[Arm.RIFLE]!;
    expect(run(s, fire, rifle.cooldownTicks * rifle.magazine)).toHaveLength(rifle.magazine);
    expect(s.primaryAmmo).toBe(0);
    run(s, command({ buttons: Button.FIRE }), rifle.cooldownTicks);
    expect(s.reloadTicks).toBeGreaterThan(0);
    run(s, command(), rifle.reloadTicks);
    expect(s.primaryAmmo).toBe(rifle.magazine);
  });

  test("the pistol needs a fresh press for every shot", () => {
    const s = makePlayer({ slot: Slot.SECONDARY });
    const held = command({ buttons: Button.FIRE, slot: Slot.SECONDARY });
    expect(run(s, held, 60)).toHaveLength(1);
    run(s, command({ slot: Slot.SECONDARY }), 1);
    expect(run(s, held, 1)).toHaveLength(1);
  });

  test("there is one grenade per round", () => {
    const s = makePlayer({ slot: Slot.UTILITY });
    const throwIt = command({ buttons: Button.FIRE, slot: Slot.UTILITY });
    const letGo = command({ slot: Slot.UTILITY });
    expect(run(s, throwIt, 1)).toHaveLength(0);
    expect(run(s, letGo, 1)).toHaveLength(1);
    run(s, letGo, 120);
    expect([...run(s, throwIt, 1), ...run(s, letGo, 1)]).toHaveLength(0);
  });

  test("switching cancels a reload and does not skip a cooldown", () => {
    const s = makePlayer({ primaryAmmo: 5 });
    run(s, command({ buttons: Button.RELOAD }), 2);
    expect(s.reloadTicks).toBeGreaterThan(0);
    run(s, command({ slot: Slot.MELEE }), 1);
    expect(s.reloadTicks).toBe(0);
    run(s, command({ slot: Slot.PRIMARY }), 200);
    expect(s.primaryAmmo).toBe(5);

    const m = makePlayer({ slot: Slot.MELEE, cooldown: 30 });
    run(m, command({ slot: Slot.PRIMARY }), 1);
    expect(m.cooldown).toBeGreaterThan(25);
  });
});

describe("the contract with the client", () => {
  test("SIM_FIELDS lists every simulated field", () => {
    expect([...SIM_FIELDS].sort()).toEqual(Object.keys(makePlayer()).sort());
  });

  test("random play is repeatable and never ends up inside the map or outside it", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const cmds: Command[] = [];
    let current = command();
    for (let i = 0; i < 12_000; i++) {
      if (i % 20 === 0) {
        current = command({
          buttons: Math.floor(random() * 2048) | Button.FORWARD, yaw: random() * 6, slot: Math.floor(random() * 4),
        });
      }
      cmds.push(current);
    }
    const a = makePlayer({ ...SPAWNS[0], melee: Arm.KATANA });
    const b = makePlayer({ ...SPAWNS[0], melee: Arm.KATANA });
    let highest = 0;
    for (const cmd of cmds) {
      stepPlayer(a, cmd, DT, ARENA);
      if (overlapsAny(a, PLAYER_HALF_WIDTH, a.height, ARENA)) { throw new Error(`inside a box at ${a.x},${a.y},${a.z}`); }
      highest = Math.max(highest, a.y);
    }
    for (const cmd of cmds) { stepPlayer(b, cmd, DT, ARENA); }
    expect(a).toEqual(b);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(highest).toBeLessThan(6);
  });
});
