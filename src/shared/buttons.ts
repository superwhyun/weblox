/** Bit flags packed into the `buttons` field of each input frame. */
export const Button = {
  FORWARD: 1,
  BACK: 2,
  LEFT: 4,
  RIGHT: 8,
  JUMP: 16,
  SLIDE: 32,
  FIRE: 64,
  RELOAD: 128,
  AIM: 256,
} as const;
export const ALL_BUTTONS = 511;

export const has = (buttons: number, flag: number): boolean => (buttons & flag) !== 0;
