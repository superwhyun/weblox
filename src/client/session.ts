import { Client, type Room } from "@colyseus/sdk";
import type { BotLevel } from "../shared/bots.ts";
import { ROOM_NAME } from "../shared/constants.ts";
import type { DuelState } from "../shared/schema.ts";
import type { Identity } from "./account.ts";

const TOKEN_KEY = "weblox.seat";
export type DuelConnection = Room<any, DuelState>;

const client = new Client(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`);

export const invitedRoom = (): string | null => new URLSearchParams(location.search).get("room");
export const inviteLink = (roomId: string): string => `${location.origin}${location.pathname}?room=${encodeURIComponent(roomId)}`;
export const forgetSeat = (): void => sessionStorage.removeItem(TOKEN_KEY);

function track(room: DuelConnection): DuelConnection {
  const save = () => sessionStorage.setItem(TOKEN_KEY, room.reconnectionToken);
  save();
  room.onReconnect(save);
  // Short drops right after joining are worth retrying too.
  room.reconnection.minUptime = 0;
  history.replaceState(null, "", inviteLink(room.roomId));
  return room;
}

/** Takes back the seat this tab held before a page reload, if it is still reserved. */
export async function resumeSeat(): Promise<DuelConnection | null> {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const roomId = invitedRoom();
  if (!token || !roomId || token.split(":")[0] !== roomId) { return null; }
  try {
    return track(await client.reconnect<DuelState>(token));
  } catch {
    // The seat has expired. The normal join form takes over.
    forgetSeat();
    return null;
  }
}

export async function enter(identity: Identity): Promise<DuelConnection> {
  const roomId = invitedRoom();
  return track(roomId
    ? await client.joinById<DuelState>(roomId, identity)
    : await client.create<DuelState>(ROOM_NAME, identity));
}

export const enterBotGame = async (identity: Identity, bot: BotLevel): Promise<DuelConnection> =>
  track(await client.create<DuelState>(ROOM_NAME, { ...identity, bot }));
