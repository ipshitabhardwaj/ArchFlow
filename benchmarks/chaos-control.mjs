import { Distributed } from "@archflow/simulation-engine";
import { Distributed as Old } from "../coverage/p5base/packages/simulation-engine/dist/index.js";
import { scenario } from "@archflow/contracts";
import { writeFileSync } from "node:fs";
import { Session } from "node:inspector/promises";
import assert from "node:assert/strict";
const g = scenario(12);
const long = process.argv.includes("--long");
g.workload.duration = long ? 360000 : 70000;
if (long) {
  g.limits.events = 5000000;
  g.limits.operations = 3000000;
}
const measurements = [];
for (let i = -1; i < 6; i++) {
  const run = [];
  for (const Engine of i % 2 ? [Old, Distributed] : [Distributed, Old]) {
    const t = performance.now(),
      r = new Engine(g).run();
    run.push({
      version: Engine === Old ? "prior" : "current",
      ms: performance.now() - t,
      events: r.processed,
    });
  }
  assert.equal(run[0].events, run[1].events);
  if (i >= 0) measurements.push(run);
}
const session = new Session();
session.connect();
await session.post("Profiler.enable");
await session.post("Profiler.start");
for (let i = 0; i < 4; i++) new Distributed(g).run();
const { profile } = await session.post("Profiler.stop");
session.disconnect();
const flat = {};
for (const node of profile.nodes) {
  const key = node.callFrame.functionName || "(anonymous)";
  flat[key] = (flat[key] || 0) + node.hitCount;
}
const hot = Object.entries(flat)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 16);
console.log(measurements, hot);
writeFileSync(
  long ? "docs/chaos/evidence/long.json" : "docs/chaos/evidence/control.json",
  JSON.stringify({ measurements, hot }, null, 2),
);
