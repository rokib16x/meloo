import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional; CI sets variables directly.
}

export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@modules": resolve(import.meta.dirname, "modules"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Tests share one database and reset it; run files one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
