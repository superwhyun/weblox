import { armsFor, SLOT_COUNT, type Loadout } from "../../shared/weapons.ts";

/** One random weapon per slot. */
export const randomLoadout = (random: () => number = Math.random): Loadout =>
  Array.from({ length: SLOT_COUNT }, (_, slot) => {
    const arms = armsFor(slot);
    return arms[Math.floor(random() * arms.length)]!;
  }) as unknown as Loadout;
