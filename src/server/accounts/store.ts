import { resolve } from "node:path";
import { AccountStore } from "./AccountStore.ts";

const DEFAULT_PATH = "data/weblox.sqlite";

/** Opened when the server starts, so that a bad path fails right away. */
export const accounts = new AccountStore(
  process.env.WEBLOX_DB === ":memory:" ? ":memory:" : resolve(process.env.WEBLOX_DB || DEFAULT_PATH),
);
