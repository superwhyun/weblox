import "../env.ts";
import { apiUrl } from "../rewards/config.ts";
import { SkinShop } from "./SkinShop.ts";
import { WalletSkins } from "./WalletSkins.ts";

const gameId = process.env.METANOMIC_GAME_ID || null;
export const skinShop = new SkinShop(apiUrl(), gameId);
/** Shared by the menu and the rooms, so that both see the same answer. */
export const walletSkins = new WalletSkins(apiUrl(), gameId);
