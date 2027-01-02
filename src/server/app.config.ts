import { defineRoom, defineServer } from "colyseus";
import { ROOM_NAME } from "../shared/constants.ts";
import { accountApi } from "./accounts/api.ts";
import { accounts, bank } from "./accounts/store.ts";
import { loginApi } from "./accounts/loginApi.ts";
import { WalletLogin } from "./accounts/WalletLogin.ts";
import { DuelRoom } from "./DuelRoom.ts";
import { balances, chainId, walletOrigins } from "./rewards/config.ts";
import { RewardPayer } from "./rewards/RewardPayer.ts";
import { skinApi } from "./skins/api.ts";
import { skinShop, walletSkins } from "./skins/store.ts";
import { versionApi } from "./version.ts";

const walletLogin = new WalletLogin(chainId(), walletOrigins());
if (bank) { new RewardPayer(accounts.rewards, bank).start(); }

/** Read by the `colyseus/vite` plugin and by the tests. */
export const server = defineServer({
  rooms: { [ROOM_NAME]: defineRoom(DuelRoom) },
  express: (app) => { app.use(accountApi(accounts), loginApi(accounts, walletLogin, balances()), skinApi(accounts, walletSkins, skinShop), versionApi()); },
});

export default server;
