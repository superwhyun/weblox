import { defineRoom, defineServer } from "colyseus";
import { ROOM_NAME } from "../shared/constants.ts";
import { accountApi } from "./accounts/api.ts";
import { accounts, bank } from "./accounts/store.ts";
import { walletApi } from "./accounts/walletApi.ts";
import { WalletLogin } from "./accounts/WalletLogin.ts";
import { DuelRoom } from "./DuelRoom.ts";
import { chainId, walletOrigins } from "./rewards/config.ts";
import { RewardPayer } from "./rewards/RewardPayer.ts";

const walletLogin = new WalletLogin(chainId(), walletOrigins());
if (bank) { new RewardPayer(accounts.rewards, bank).start(); }

/** Read by the `colyseus/vite` plugin and by the tests. */
export const server = defineServer({
  rooms: { [ROOM_NAME]: defineRoom(DuelRoom) },
  express: (app) => { app.use(accountApi(accounts), walletApi(accounts, walletLogin)); },
});

export default server;
