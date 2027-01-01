export interface ArmorSpec {
  label: string;
  /** What it is for, shown where equipment is chosen. */
  role: string;
  /** Share of every hit that the armour takes. */
  absorb: number;
  /** Factor on walking, crouching, sliding, and dashing. Exactly 1 leaves movement untouched. */
  speed: number;
}

export const Armor = { NONE: 0, LIGHT: 1, HEAVY: 2 } as const;

export const ARMORS: readonly ArmorSpec[] = [
  { label: "없음", role: "가장 빠르게 움직임", absorb: 0, speed: 1 },
  { label: "경량", role: "피해 5% 감소, 속도 5% 감소", absorb: 0.05, speed: 0.95 },
  { label: "중량", role: "피해 12% 감소, 속도 15% 감소", absorb: 0.12, speed: 0.85 },
];

export const armorOf = (armor: number): ArmorSpec => ARMORS[armor] ?? ARMORS[Armor.NONE]!;

/** HP lost to a hit through armour. A hit always costs something. */
export const absorbed = (damage: number, armor: number): number =>
  (damage > 0 ? Math.max(1, Math.round(damage * (1 - armorOf(armor).absorb))) : 0);
