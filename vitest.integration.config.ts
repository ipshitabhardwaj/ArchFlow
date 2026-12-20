import { defineConfig } from "vitest/config";

// Multi-client tests against the real FastAPI + PostgreSQL stack. Needs Python with
// backend/requirements-dev.txt installed (set ARCHFLOW_PYTHON to its interpreter).
export default defineConfig({
  test: {
    include: ["tests/integration/**/*.integration.ts"],
    globalSetup: ["tests/integration/global.mjs"],
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
});
