import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "./tests/globalSetup.ts",
    testTimeout: 20000,
    hookTimeout: 120000,
    fileParallelism: false
  }
});
