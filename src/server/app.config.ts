import { defineRoom, defineServer } from "colyseus";
import { ROOM_NAME } from "../shared/constants.ts";
import { DuelRoom } from "./DuelRoom.ts";

/** Read by the `colyseus/vite` plugin and by the tests. */
export const server = defineServer({
  rooms: { [ROOM_NAME]: defineRoom(DuelRoom) },
});

export default server;
