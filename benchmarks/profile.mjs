// Diagnostic only. Timings from this instrumented process never feed benchmark rows.
import { Simulation } from "@archflow/simulation-engine";
import { readFileSync, writeFileSync } from "node:fs";
import { identity } from "../scripts/headless.mjs";
const { manifest } = JSON.parse(
  readFileSync("docs/audits/data/stress.json"),
).workloads.find((x) => x.name === "nearLimit");
const sim = new Simulation(manifest);
while (!sim.inspect().reason) sim.batch(25000);
const summaries = [];
for (let i = 0; i < 5; i++) {
  const original = Float64Array.prototype.sort;
  let sortMs = 0;
  Float64Array.prototype.sort = function (...args) {
    const t = performance.now();
    try {
      return original.apply(this, args);
    } finally {
      sortMs += performance.now() - t;
    }
  };
  try {
    const t = performance.now();
    const r = sim.result();
    summaries.push({
      samples: r.observation.completed,
      summaryMs: performance.now() - t,
      sortMs,
    });
  } finally {
    Float64Array.prototype.sort = original;
  }
}
writeFileSync(
  "docs/audits/data/sorting.json",
  JSON.stringify({ identity, summaries }, null, 2),
);
console.log(summaries);
