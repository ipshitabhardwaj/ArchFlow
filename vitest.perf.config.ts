import { defineConfig } from "vitest/config";

// Report-only collaboration measurements (docs/collab/performance.md). Same real stack as the integration tests.
// Run one measurement at a time under a command time cap: npx vitest run --config vitest.perf.config.ts -t "<name>"
export default defineConfig({
  test: {
    include: ["tests/perf/**/*.perf.ts"],
    globalSetup: ["tests/integration/global.mjs"],
    testTimeout: 160000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
});
