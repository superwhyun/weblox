/** Four flat tones per surface, from shadow to highlight. Shadows shift in hue instead of just going dark. */
export type Ramp = readonly [string, string, string, string];

export const RAMPS = {
  wall: ["#7c849b", "#949bad", "#bcc1cb", "#d8dbe0"],
  floor: ["#8a92aa", "#a9afbd", "#d2d5da", "#e2e4e7"],
  deck: ["#707997", "#8790a6", "#b2b9c6", "#ccd1d9"],
  dark: ["#242838", "#353b50", "#4d556e", "#6b7590"],
  yellow: ["#b56a08", "#e29a10", "#ffc928", "#ffe570"],
  blue: ["#12527e", "#1b78b4", "#2fa4e0", "#79d0f7"],
  orange: ["#a63a10", "#dc5f14", "#ff8a24", "#ffbc5e"],
  white: ["#9fb0cc", "#c9d3e4", "#f1f4f8", "#ffffff"],
  leaf: ["#14602c", "#1f8a38", "#3fb54a", "#8fdc5c"],
  trunk: ["#4a2a1c", "#6e4028", "#915a36", "#b67c4c"],
  red: ["#8f0717", "#cf1020", "#f5262b", "#ff6a5c"],
  visor: ["#1a0a14", "#2c1420", "#4a2433", "#8c5a68"],
  gunYellow: ["#a8570c", "#e08f0c", "#ffc21a", "#ffe65c"],
  gunLight: ["#b8660c", "#eda012", "#ffd42e", "#fff07d"],
  gunDark: ["#15151d", "#2c2d39", "#474a59", "#747a8c"],
  gunBlack: ["#0e0e14", "#1e1f28", "#333541", "#555a69"],
  gunAccent: ["#8c2a10", "#d1491a", "#f76b25", "#ff9d52"],
  steel: ["#66748f", "#98a6bd", "#d3dbe6", "#ffffff"],
  sleeve: ["#14551f", "#1f7a29", "#35a135", "#63c74c"],
  glove: ["#0f2b33", "#1b4550", "#2a636d", "#468a90"],
  skin: ["#a8613f", "#dd9a6c", "#fbc797", "#ffe3bf"],
  grenade: ["#0c5a22", "#178a30", "#2fb944", "#86e06a"],
} as const satisfies Record<string, Ramp>;
export type RampName = keyof typeof RAMPS;

export const INK = { world: "#262a3a", far: "#5f7ea6", gun: "#3b1606", black: "#08080d", enemy: "#3d0410", hand: "#1a0f12", leaf: "#0a2c16" } as const;
