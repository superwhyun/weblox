/** Simulation rate in Hz. One client input advances exactly one step. */
export const TICK_RATE = 60;
/** Interval between state patches, in milliseconds. */
export const PATCH_MS = 33;
/** How far in the past remote players are drawn. Must cover about two patches. */
export const INTERP_DELAY_MS = 80;
export const MAX_REWIND_MS = 400;

export const PLAYER_HALF_WIDTH = 0.4;
export const STAND_HEIGHT = 1.8;
export const CROUCH_HEIGHT = 1.1;
/** Distance from the top of the head down to the eyes. */
export const EYE_OFFSET = 0.2;
export const HEAD_SIZE = 0.45;
export const HEAD_HALF_WIDTH = 0.25;

export const WALK_SPEED = 7;
export const CROUCH_SPEED = 3.5;
export const GROUND_ACCEL = 75;
export const AIR_ACCEL = 20;
export const GRAVITY = 22;
export const JUMP_SPEED = 8;
export const MAX_FALL_SPEED = 40;
/**
 * Highest point the feet can reach. Above every jump, so only an upward dash ever meets it,
 * and below the top of the outer walls, so nobody can leave the map.
 */
export const CEILING = 5.8;
export const STEP_HEIGHT = 0.55;

export const SLIDE_SPEED = 12.5;
export const SLIDE_MIN_SPEED = 4.5;
export const SLIDE_DRAG = 1.2;
export const SLIDE_TICKS = 42;
export const SLIDE_COOLDOWN_TICKS = 30;

export const MAX_HP = 150;
export const ROUNDS_TO_WIN = 5;
export const COUNTDOWN_SECONDS = 3;
export const ROUND_SECONDS = 90;
export const ROUND_END_SECONDS = 3;
/** Time the result stays up after an opponent leaves, before the room reopens. */
export const FORFEIT_SECONDS = 5;
export const RECONNECT_SECONDS = 20;
export const MAX_NAME_LENGTH = 12;

export const ROOM_NAME = "duel";
