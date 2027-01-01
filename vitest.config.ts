import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    env: { WEBLOX_DB: ":memory:" },
    testTimeout: 15_000,
    coverage: { include: ["src/shared/**", "src/server/**"] },
  },
});
