import { defineConfig } from "vite";
import { colyseus } from "colyseus/vite";

export default defineConfig({
  build: { outDir: "dist/client", chunkSizeWarningLimit: 900 },
  plugins: [
    // Runs the game server inside Vite's dev server, and serves the built client in production.
    colyseus({ serverEntry: "/src/server/app.config.ts", port: 2567, serveClient: true, tunnel: false }),
  ],
});
