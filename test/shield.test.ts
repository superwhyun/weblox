import { describe, expect, test } from "vitest";
import { Button } from "../src/shared/buttons.ts";
import { resolveShots } from "../src/shared/combat.ts";
import { CROUCH_HEIGHT, WALK_SPEED } from "../src/shared/constants.ts";
import { armOf, freshLoadout, stepPlayer, type Action, type SimState } from "../src/shared/player.ts";
import { blastCover, isCovered, isShieldUp, splitHit } from "../src/shared/shield.ts";
import { Arm, Slot, SWITCH_TICKS, WEAPONS } from "../src/shared/weapons.ts";
import { command, DT, FLOOR, makePlayer } from "./helpers.ts";

const bearer = (over: Partial<SimState> = {}) => makePlayer({ ...freshLoadout([Arm.RIFLE, Arm.SHIELD, Arm.KNIFE, Arm.GRENADE]), grounded: true, ...over });
const run = (s: SimState, buttons: number, ticks: number, slot: number = Slot.SECONDARY) => {
  const actions: Action[] = [];
  for (let i = 0; i < ticks; i++) { const a = stepPlayer(s, command({ buttons, slot }), DT, [FLOOR]); if (a) { actions.push(a); } }
  return actions;
};
const speed = (s: SimState) => Math.hypot(s.vx, s.vz);

describe("holding a shield", () => {
  test("it covers only after it has been raised, and not while a shot is still cooling down", () => {
    const s = bearer();
    run(s, 0, 1);
    expect(isShieldUp(s)).toBe(false);
    run(s, 0, SWITCH_TICKS);
    expect(isShieldUp(s)).toBe(true);
    const sniper = bearer({ primary: Arm.SNIPER, primaryAmmo: 5 });
    run(sniper, Button.FIRE, 1, Slot.PRIMARY);
    run(sniper, 0, SWITCH_TICKS + 5);
    expect(isShieldUp(sniper)).toBe(false);
    run(sniper, 0, WEAPONS[Arm.SNIPER]!.cooldownTicks);
    expect(isShieldUp(sniper)).toBe(true);
  });

  test("neither mouse button nor R does anything, and the durability never comes back", () => {
    const s = bearer({ secondaryAmmo: 50 });
    expect(run(s, Button.FIRE | Button.AIM | Button.RELOAD, 300)).toHaveLength(0);
    run(s, 0, 60, Slot.PRIMARY);
    run(s, 0, 60);
    expect(s).toMatchObject({ secondaryAmmo: 50, reloadTicks: 0, scopeTicks: 0 });
  });

  test("a quick stab lowers it until it has been raised again", () => {
    const s = bearer();
    run(s, 0, 20);
    expect(run(s, Button.QUICK_MELEE, 1)).toMatchObject([{ kind: "melee", stab: true }]);
    const down = WEAPONS[Arm.KNIFE]!.cooldownTicks;
    run(s, 0, down);
    expect([armOf(s), isShieldUp(s)]).toEqual([Arm.SHIELD, false]);
    run(s, 0, SWITCH_TICKS);
    expect(isShieldUp(s)).toBe(true);
  });

  test("slows walking, allows crouching but no slide, and weighs nothing once broken or put away", () => {
    const s = bearer();
    run(s, Button.FORWARD, 60);
    expect(speed(s)).toBeCloseTo(WALK_SPEED * 0.6, 5);
    run(s, Button.FORWARD | Button.SLIDE, 20);
    expect(s).toMatchObject({ slideTicks: 0, height: CROUCH_HEIGHT });
    const broken = bearer({ secondaryAmmo: 0 });
    run(broken, Button.FORWARD, 60);
    expect(speed(broken)).toBe(WALK_SPEED);
    const armed = bearer();
    run(armed, Button.FORWARD, 60, Slot.PRIMARY);
    expect(speed(armed)).toBe(WALK_SPEED);
  });

  test("taking it out ends a slide", () => {
    const s = bearer();
    run(s, Button.FORWARD, 30, Slot.PRIMARY);
    run(s, Button.FORWARD | Button.SLIDE, 3, Slot.PRIMARY);
    expect(s.slideTicks).toBeGreaterThan(0);
    run(s, Button.FORWARD | Button.SLIDE, 2);
    expect(s.slideTicks).toBe(0);
  });
});

describe("what a shield stops", () => {
  // Looks along -Z.
  const target = { x: 0, y: 0, z: 0, height: 1.8, yaw: 0, shielded: true };
  const from = (degrees: number, distance = 5) => {
    const a = (degrees * Math.PI) / 180;
    return { x: Math.sin(a) * distance, y: 0, z: -Math.cos(a) * distance };
  };

  test("60 degrees to either side of the front", () => {
    expect([0, 55, -55, 65, -65, 90, 180].map((d) => isCovered(target, from(d)))).toEqual([true, true, true, false, false, false, false]);
    expect(isCovered({ ...target, shielded: false }, from(0))).toBe(false);
  });

  test("a shot at the shield is never critical, one from the side or behind is", () => {
    const shot = (degrees: number, arm: number, more: Partial<Action> = {}, distance = 5) => {
      const s = { ...bearer(), ...from(degrees, distance), scopeTicks: 99 };
      const yaw = Math.atan2(s.x, s.z);
      return resolveShots(s, yaw, 0, { kind: WEAPONS[arm]!.kind, arm, seq: 1, ...more }, target, [FLOOR])[0]!;
    };
    expect(shot(0, Arm.SNIPER)).toMatchObject({ hit: true, head: false, damage: 80, blocked: true });
    expect(shot(90, Arm.SNIPER)).toMatchObject({ hit: true, head: true, damage: 160, blocked: false });
    expect(shot(0, Arm.KNIFE, { stab: true }, 2)).toMatchObject({ damage: 40, blocked: true });
    expect(shot(180, Arm.KNIFE, { stab: true }, 2)).toMatchObject({ damage: 150, blocked: false });
  });

  test("half an explosion in front, and none underfoot or behind", () => {
    const at = (x: number, y: number, z: number) => blastCover(target, { x, y, z });
    expect([at(0, 0.1, -3), at(0, 1.2, -0.6), at(0, 0.1, -0.6), at(0, 0.1, 3), at(3, 0.1, 0)]).toEqual([0.5, 0.5, 0, 0, 0]);
  });

  test("damage beyond the durability goes through", () => {
    expect(splitHit(80, 1, 120)).toEqual({ blocked: 80, through: 0 });
    expect(splitHit(80, 1, 30)).toEqual({ blocked: 30, through: 50 });
    expect(splitHit(95, 0.5, 120)).toEqual({ blocked: 48, through: 47 });
    expect(splitHit(50, 1, 0)).toEqual({ blocked: 0, through: 50 });
  });
});
