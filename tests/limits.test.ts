import { readFileSync } from "node:fs";
import { test, expect } from "vitest";
import { parseManifest } from "../packages/contracts/src/index.js";
const m = parseManifest(readFileSync("examples/manifest.json", "utf8"));
test.each([
  { maxPending: 0 },
  { maxPending: 100002 },
  { maxSamples: 1000001 },
  { maxSamples: 1.1 },
])("rejects resource override %j", (limits) => {
  expect(() =>
    parseManifest(JSON.stringify({ ...m, limits: { ...m.limits, ...limits } })),
  ).toThrow();
});
test("v1 admission stays backward compatible", () => {
  expect(m.limits).toEqual({ maxInFlight: 10000, maxEvents: 100000 });
  expect(
    parseManifest(
      JSON.stringify({
        ...m,
        limits: { ...m.limits, maxSamples: 1, maxPending: 1 },
      }),
    ).limits.maxPending,
  ).toBe(1);
});
