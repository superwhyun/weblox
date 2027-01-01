import { defineRoom, defineServer } from "colyseus";
import { ROOM_NAME } from "../shared/constants.ts";
import { accountApi } from "./accounts/api.ts";
import { accounts } from "./accounts/store.ts";
import { DuelRoom } from "./DuelRoom.ts";

/** Read by the `colyseus/vite` plugin and by the tests. */
export const server = defineServer({
  rooms: { [ROOM_NAME]: defineRoom(DuelRoom) },
  express: (app) => { app.use(accountApi(accounts)); },
});

export default server;
