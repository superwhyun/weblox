import "../env.ts";
import { resolve } from "node:path";
import { rewardBank } from "../rewards/config.ts";
import { AccountStore } from "./AccountStore.ts";

const DEFAULT_PATH = "data/weblox.sqlite";
const MEMORY = ":memory:";
const path = process.env.WEBLOX_DB === MEMORY ? MEMORY : resolve(process.env.WEBLOX_DB || DEFAULT_PATH);

/** Tests keep their data in memory. They must never pay real rewards, and a debt must survive a restart. */
export const bank = path === MEMORY ? null : rewardBank();

/** Opened when the server starts, so that a bad path fails right away. */
export const accounts = new AccountStore(path, bank !== null);
