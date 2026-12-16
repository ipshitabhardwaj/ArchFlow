import { Distributed } from "@archflow/simulation-engine";
import { cases, scenario } from "@archflow/contracts";
import os from "node:os";
import { writeFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const dir = "docs/distributed/";
mkdirSync(dir, { recursive: true });
const trials = [],
  results = [];
for (const [i, name] of cases.entries()) {
  const r = new Distributed(scenario(i)).run();
  assert.equal(r.reason, "horizon");
  const { trace, ...compact } = r;
  results.push({ name, ...compact });
  console.log(
    name,
    r.processed,
    r.counts.roots,
    r.counts.success,
    r.counts.rejected,
    r.counts.timedOut,
    r.counts.attempts,
    r.counts.acked,
    r.stock.jobs,
    r.latency.meanMs,
  );
}
const large = scenario(12);
large.workload.duration = 400000;
large.limits.events = 5000000;
large.limits.operations = 3000000;
const limited = scenario(11);
limited.retry.timeout = 1;
limited.retry.retries = 8;
limited.retry.base = 0;
limited.limits.operations = 12000;
for (const [name, g] of [
  ["commerce", large],
  ["limit", limited],
  ["cached", scenario(3)],
]) {
  for (let i = -1; i < 3; i++) {
    const start = performance.now(),
      d = new Distributed(g);
    let rss = process.memoryUsage().rss;
    while (!d.batch(10000).reason)
      rss = Math.max(rss, process.memoryUsage().rss);
    const r = d.result(),
      ms = performance.now() - start;
    if (name === "commerce") assert.ok(r.processed >= 1000000);
    assert.equal(r.reason, name === "limit" ? "operations" : "horizon");
    const t = {
      name,
      i,
      ms,
      events: r.processed,
      eventsPerSecond: (1000 * r.processed) / ms,
      roots: r.counts.roots,
      requestsPerSecond: (1000 * r.counts.roots) / ms,
      successfulPerSecond: (1000 * r.counts.success) / ms,
      amplification: r.amplification,
      peakPending: r.peak,
      cacheEntries: r.components.reduce((a, x) => a + x.cacheEntries, 0),
      rssMiB: Math.max(rss, process.memoryUsage().rss) / 2 ** 20,
      reason: r.reason,
    };
    if (i >= 0) trials.push(t);
    console.log(name, i, ms, t.events, t.amplification);
  }
}
writeFileSync(
  dir + "experiments.json",
  JSON.stringify(
    {
      node: process.version,
      cpu: os.cpus()[0].model,
      ram: os.totalmem(),
      os: os.version(),
      results,
      large,
      limited,
      trials,
    },
    null,
    2,
  ),
);
