import "../env.ts";
import { apiUrl } from "../rewards/config.ts";
import { WalletSkins } from "./WalletSkins.ts";

/** Shared by the menu and the rooms, so that both see the same answer. */
export const walletSkins = new WalletSkins(apiUrl(), process.env.METANOMIC_GAME_ID || null);
