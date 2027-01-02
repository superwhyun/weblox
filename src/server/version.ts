import express, { type Router } from "express";
import { VERSION_PATH, type Build, type VersionResponse } from "../shared/build.ts";

/** Filled in by `vite build`, see vite.config.ts. */
declare const __BUILD__: Build | undefined;

/** Answered by the running process, so a server that failed to restart still shows its old version. */
export function versionApi(build: Build | null = typeof __BUILD__ === "undefined" ? null : __BUILD__): Router {
  const router = express.Router();
  router.get(VERSION_PATH, (_req, res) => { res.set("Cache-Control", "no-store").json({ build } satisfies VersionResponse); });
  return router;
}
