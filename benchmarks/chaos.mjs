import { Distributed } from "@archflow/simulation-engine";
import { scenario } from "@archflow/contracts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
const p = "docs/chaos/evidence/",
  suites = JSON.parse(readFileSync(p + "suites.json"));
const oldPath = "coverage/p5base/packages/simulation-engine/dist/index.js";
const prior = existsSync(oldPath)
  ? (await import("../" + oldPath)).Distributed
  : null;
const results = [];
const study = (i, j) => suites[i].variants[j].spec;
const g = scenario(12);
g.workload.duration = 360000;
g.limits.events = 5000000;
g.limits.operations = 3000000;
const large = {
  manifest: g,
  chaos: {
    ...study(8, 1).chaos,
    recovery: { ...study(8, 1).chaos.recovery, bin: 4000 },
  },
};
const jobs = [
  ["no fault", { manifest: study(8, 1).manifest }],
  ["one fault", study(1, 0)],
  ["compound", study(8, 1)],
  ["retry", study(3, 1)],
  ["flash", study(6, 1)],
  ["large", large],
];
if (prior) {
  for (let i = 0; i < 14; i++)
    for (const seed of [42, 43, 44]) {
      const m = { ...scenario(i), seed };
      assert.deepEqual(new Distributed(m).run(), new prior(m).run());
    }
  jobs.push(["prior large", { manifest: g }, prior]);
}
jobs.push(["current large", { manifest: g }]);
for (const [name, s, Engine = Distributed] of jobs) {
  const runs = [];
  for (let i = -1; i < 3; i++) {
    const before = performance.now();
    const d = new Engine(s.manifest, s.chaos);
    let count = 0,
      rss = 0,
      heap = 0;
    do {
      d.batch(16384);
      const mem = process.memoryUsage();
      rss = Math.max(rss, mem.rss);
      heap = Math.max(heap, mem.heapUsed);
      count++;
    } while (!d.inspect().reason);
    const r = d.result(),
      ms = performance.now() - before;
    if (name.includes("large")) assert.ok(r.processed >= 1000000);
    assert.equal(r.reason, "horizon");
    if (i >= 0)
      runs.push({
        ms,
        events: r.processed,
        eventsPerSecond: (r.processed * 1000) / ms,
        roots: r.counts.roots,
        attemptsPerRoot: r.counts.attempts / r.counts.roots,
        operationsPerRoot: r.counts.operations / r.counts.roots,
        peakPending: r.peak,
        reason: r.reason,
        samples: count,
        rss,
        heap,
      });
  }
  console.log(
    name,
    runs.map((t) => Math.round(t.ms)),
    runs[0].events,
    runs[0].peakPending,
  );
  results.push({ name, s, runs });
}
writeFileSync(
  p + "benchmark.json",
  JSON.stringify(
    {
      node: process.version,
      cpu: os.cpus()[0].model,
      os: os.version(),
      ram: os.totalmem(),
      parity: prior ? 42 : 0,
      results,
    },
    null,
    2,
  ),
);
