import { Arm } from "../../shared/weapons.ts";

/** One thing the player can hear. Takes are recordings of the same sound, picked in turn so that bursts do not sound copied. */
export interface Cue {
  /** File names in `samples`, without the extension. */
  takes: readonly string[];
  /** Set by measurement, so that guns stand above reloads and footsteps. */
  gain: number;
  /** More than this many at once and the oldest fades out, which keeps fast fire clear. */
  voices: number;
  /** Random change of pitch, as a fraction. */
  drift: number;
  /** Share of the sound that is sent into the echo of the arena. */
  echo: number;
}

const takes = (name: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${name}-${i + 1}`);

export const CUES = {
  rifle: { takes: takes("rifle", 3), gain: 1.2, voices: 4, drift: 0.03, echo: 0.16 },
  pistol: { takes: takes("pistol", 3), gain: 1.4, voices: 3, drift: 0.03, echo: 0.16 },
  shotgun: { takes: takes("shotgun", 3), gain: 1.5, voices: 3, drift: 0.03, echo: 0.2 },
  sniper: { takes: takes("sniper", 2), gain: 1.7, voices: 2, drift: 0.02, echo: 0.34 },
  smg: { takes: takes("smg", 4), gain: 1.5, voices: 4, drift: 0.04, echo: 0.1 },
  launcher: { takes: takes("launcher", 1), gain: 1.05, voices: 2, drift: 0.03, echo: 0.2 },
  explosion: { takes: takes("explosion", 2), gain: 1.35, voices: 3, drift: 0.05, echo: 0.3 },
  knife: { takes: takes("knife", 3), gain: 0.6, voices: 2, drift: 0.06, echo: 0.04 },
  katana: { takes: takes("katana", 2), gain: 0.45, voices: 2, drift: 0.05, echo: 0.05 },
  hammer: { takes: takes("hammer", 2), gain: 0.4, voices: 2, drift: 0.05, echo: 0.05 },
  throwing: { takes: takes("throw", 1), gain: 0.37, voices: 2, drift: 0.05, echo: 0.03 },
  hitBody: { takes: takes("hit-body", 3), gain: 0.55, voices: 3, drift: 0.05, echo: 0 },
  hitHead: { takes: takes("hit-head", 2), gain: 0.8, voices: 3, drift: 0.03, echo: 0 },
  kill: { takes: takes("kill", 1), gain: 1, voices: 1, drift: 0, echo: 0.1 },
  hurt: { takes: takes("hurt", 2), gain: 0.6, voices: 2, drift: 0.05, echo: 0 },
  reloadRifle: { takes: takes("reload-rifle", 1), gain: 0.5, voices: 1, drift: 0, echo: 0.03 },
  reloadPistol: { takes: takes("reload-pistol", 1), gain: 0.26, voices: 1, drift: 0, echo: 0.03 },
  reloadShotgun: { takes: takes("reload-shotgun", 1), gain: 0.3, voices: 1, drift: 0, echo: 0.03 },
  reloadSniper: { takes: takes("reload-sniper", 1), gain: 0.75, voices: 1, drift: 0, echo: 0.03 },
  reloadLauncher: { takes: takes("reload-launcher", 1), gain: 0.56, voices: 1, drift: 0, echo: 0.03 },
  reloadSmg: { takes: takes("reload-smg", 1), gain: 0.47, voices: 1, drift: 0, echo: 0.03 },
} as const satisfies Record<string, Cue>;

export type CueName = keyof typeof CUES;
export const CUE_NAMES = Object.keys(CUES) as CueName[];

/** What an attack with each weapon sounds like. Thrown tools and the first-aid kit have sounds of their own. */
export const ATTACK_CUES: Readonly<Partial<Record<number, CueName>>> = {
  [Arm.RIFLE]: "rifle", [Arm.PISTOL]: "pistol", [Arm.SHOTGUN]: "shotgun", [Arm.SNIPER]: "sniper", [Arm.SMG]: "smg",
  [Arm.LAUNCHER]: "launcher", [Arm.KNIFE]: "knife", [Arm.KATANA]: "katana", [Arm.HAMMER]: "hammer",
};

export const RELOAD_CUES: Readonly<Partial<Record<number, CueName>>> = {
  [Arm.RIFLE]: "reloadRifle", [Arm.PISTOL]: "reloadPistol", [Arm.SHOTGUN]: "reloadShotgun",
  [Arm.SNIPER]: "reloadSniper", [Arm.LAUNCHER]: "reloadLauncher", [Arm.SMG]: "reloadSmg",
};
