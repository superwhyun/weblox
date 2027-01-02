import { MAX_HP } from "./constants.ts";
import { schema, t, type SchemaType } from "@colyseus/schema";

/** One input frame. View angles travel as float32, and the step reads the decoded value on both sides. */
export const PlayerInput = schema({
  buttons: t.uint16(),
  slot: t.uint8(),
  yaw: t.float32(),
  pitch: t.float32(),
});
export type PlayerInput = SchemaType<typeof PlayerInput>;

/** Positions use float64 so that the client can confirm its prediction exactly. */
export const Player = schema({
  name: t.string().default(""),
  team: t.uint8().default(0),
  hp: t.uint8().default(MAX_HP),
  connected: t.boolean().default(true),
  rematch: t.boolean().default(false),
  yaw: t.float32().default(0),
  pitch: t.float32().default(0),

  x: t.float64().default(0),
  y: t.float64().default(0),
  z: t.float64().default(0),
  vx: t.float64().default(0),
  vy: t.float64().default(0),
  vz: t.float64().default(0),
  height: t.float64().default(1.8),
  grounded: t.boolean().default(false),
  slideTicks: t.uint8().default(0),
  slideCooldown: t.uint8().default(0),
  slideLatch: t.boolean().default(false),
  alive: t.boolean().default(true),
  frozen: t.boolean().default(false),
  slot: t.uint8().default(0),
  primary: t.uint8().default(0),
  secondary: t.uint8().default(1),
  melee: t.uint8().default(2),
  utility: t.uint8().default(3),
  /** See `skinCode`. Only looks, so the simulation never reads them. */
  primarySkin: t.uint8().default(0),
  secondarySkin: t.uint8().default(0),
  meleeSkin: t.uint8().default(0),
  primaryAmmo: t.uint8().default(0),
  secondaryAmmo: t.uint8().default(0),
  utilities: t.uint8().default(0),
  scopeTicks: t.uint8().default(0),
  armor: t.uint8().default(0),
  hurt: t.boolean().default(false),
  healing: t.float64().default(0),
  quick: t.uint8().default(0),
  quickDone: t.boolean().default(false),
  quickLatch: t.boolean().default(false),
  cookTicks: t.uint8().default(0),
  dashTicks: t.uint8().default(0),
  dashCooldown: t.uint8().default(0),
  dashLatch: t.boolean().default(false),
  cooldown: t.uint8().default(0),
  reloadTicks: t.uint8().default(0),
  triggerLatch: t.boolean().default(false),
  shotSeq: t.uint16().default(0),
});
export type Player = SchemaType<typeof Player>;

/** Anything in flight: grenades, smoke grenades, and rockets. */
export const Grenade = schema({
  arm: t.uint8().default(3),
  yaw: t.float32().default(0),
  pitch: t.float32().default(0),
  x: t.float32().default(0),
  y: t.float32().default(0),
  z: t.float32().default(0),
});
export type Grenade = SchemaType<typeof Grenade>;

export const Smoke = schema({
  x: t.float32().default(0),
  y: t.float32().default(0),
  z: t.float32().default(0),
});
export type Smoke = SchemaType<typeof Smoke>;

export const DuelState = schema({
  phase: t.string().default("waiting"),
  secondsLeft: t.uint8().default(0),
  round: t.uint8().default(0),
  score0: t.uint8().default(0),
  score1: t.uint8().default(0),
  winner: t.int8().default(-1),
  forfeit: t.boolean().default(false),
  players: t.map(Player),
  grenades: t.map(Grenade),
  smokes: t.map(Smoke),
});
export type DuelState = SchemaType<typeof DuelState>;
