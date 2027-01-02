import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";
import { colyseus } from "colyseus/vite";
import type { Build } from "./src/shared/build.ts";

const COMMIT_LENGTH = 7;

/** A missing commit must not stop a deployment. */
function commit(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", cwd: import.meta.dirname }).slice(0, COMMIT_LENGTH);
  } catch {
    return process.env.GITHUB_SHA?.slice(0, COMMIT_LENGTH) ?? "알 수 없음";
  }
}

export default defineConfig(({ command }) => ({
  define: command === "build" ? { __BUILD__: JSON.stringify({ commit: commit(), at: Date.now() } satisfies Build) } : {},
  build: { outDir: "dist/client", chunkSizeWarningLimit: 900 },
  plugins: [
    // Runs the game server inside Vite's dev server, and serves the built client in production.
    colyseus({ serverEntry: "/src/server/app.config.ts", port: 2567, serveClient: true, tunnel: false }),
  ],
}));
