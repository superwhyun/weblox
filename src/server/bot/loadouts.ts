import { ARMOR_SLOT, choicesFor, type Loadout } from "../../shared/weapons.ts";

/** A random choice for every slot, armour included. */
export const randomLoadout = (random: () => number = Math.random): Loadout =>
  Array.from({ length: ARMOR_SLOT + 1 }, (_, slot) => {
    const choices = choicesFor(slot);
    return choices[Math.floor(random() * choices.length)]!;
  }) as unknown as Loadout;
