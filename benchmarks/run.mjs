import { Simulation } from "@archflow/simulation-engine";
import { load, identity, verify, digest } from "../scripts/headless.mjs";
import os from "node:os";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const hardware = {
  cpu: os.cpus()[0].model,
  logicalCPUs: os.cpus().length,
  ramBytes: os.totalmem(),
  freeBytes: os.freemem(),
  os: os.type(),
  release: os.release(),
  version: os.version(),
};
const template = load("manifest");
function single(rate, duration, workers, queueCapacity, ms) {
  return {
    ...template,
    architecture: {
      version: 1,
      nodes: [
        template.architecture.nodes[0],
        {
          kind: "app",
          id: "pool",
          service: { kind: "fixed", ms },
          workers,
          queueCapacity,
        },
      ],
      edges: [{ kind: "request", from: "shop", to: "pool", delayMs: 0 }],
    },
    workload: {
      ...template.workload,
      arrivals: "constant",
      ratePerSecond: rate,
      durationMs: duration,
      warmupMs: 0,
    },
    limits: { maxEvents: 3000000, maxInFlight: 100000 },
  };
}
const inputs = {
  example: template,
  standard: {
    ...template,
    workload: { ...template.workload, durationMs: 240000 },
    limits: { ...template.limits, maxEvents: 300000 },
  },
  concurrent: single(50000, 3000, 4096, 128, 75),
  saturated: single(50000, 3000, 4, 32, 10),
  million: single(40000, 10000, 32, 64, 0.5),
};
function trial(m) {
  let maxRSS = process.memoryUsage().rss;
  const start = performance.now();
  const engine = new Simulation(m, 16);
  while (!engine.inspect().reason) {
    engine.batch(10000);
    maxRSS = Math.max(maxRSS, process.memoryUsage().rss);
  }
  const result = engine.result();
  const retained = engine.traces().length;
  const ms = performance.now() - start;
  maxRSS = Math.max(maxRSS, process.memoryUsage().rss);
  verify(result);
  return {
    events: result.processed,
    ...result.global,
    ms,
    eventsPerSecond: (1000 * result.processed) / ms,
    sampledRssMiB: maxRSS / 2 ** 20,
    peakPending: result.peakPending,
    retained,
    reason: result.reason,
    fingerprint: digest(result),
  };
}
const workloads = [];
for (const [name, manifest] of Object.entries(inputs)) {
  trial(manifest);
  const runs = Array.from({ length: 5 }, () => trial(manifest));
  assert.equal(new Set(runs.map((r) => r.fingerprint)).size, 1);
  const sorted = runs.slice().sort((a, b) => a.ms - b.ms);
  const median = sorted[2];
  if (name === "standard") assert.ok(median.events >= 100000);
  if (name === "million") assert.ok(median.events >= 1000000);
  if (name === "saturated") assert.ok(median.dropped > 0);
  const rangeMs = [sorted[0].ms, sorted[4].ms];
  const maxRssMiB = Math.max(...runs.map((r) => r.sampledRssMiB));
  console.log(name, median, rangeMs, maxRssMiB);
  workloads.push({ name, manifest, runs, median, rangeMs, maxRssMiB });
}
writeFileSync(
  process.argv.includes("--audit")
    ? "docs/audits/data/repeated.json"
    : "docs/benchmarks/results.json",
  JSON.stringify(
    {
      identity,
      hardware,
      command: process.argv.includes("--audit")
        ? "node benchmarks/run.mjs --audit"
        : "node benchmarks/run.mjs",
      workloads,
    },
    null,
    2,
  ) + "\n",
);
