import { Simulation, canonical } from "@archflow/simulation-engine";
import { load, identity, verify } from "../scripts/headless.mjs";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { setImmediate as yieldThread } from "node:timers/promises";
import assert from "node:assert/strict";
assert.ok(global.gc, "run with --expose-gc");
const clock = () => performance.now();
const template = load("manifest");
function model(durationMs, delayMs = 0, ms = 0.5, workers = 100) {
  return {
    ...template,
    workload: {
      ...template.workload,
      durationMs,
      warmupMs: 0,
      arrivals: "constant",
      ratePerSecond: 100000,
    },
    architecture: {
      version: 1,
      nodes: [
        template.architecture.nodes[0],
        {
          id: "station",
          kind: "app",
          workers,
          service: { kind: "fixed", ms },
          queueCapacity: 100000,
        },
      ],
      edges: [{ kind: "request", from: "shop", to: "station", delayMs }],
    },
    limits: { maxEvents: 4000000, maxInFlight: 100000 },
  };
}
const fixtures = {
  small: model(100),
  medium: model(1000),
  pending: model(1100, 900),
  queue: model(950, 0, 1000, 1),
  serial: {
    ...template,
    limits: { maxEvents: 4000000, maxInFlight: 100000 },
    workload: { ...template.workload, durationMs: 600000 },
  },
  nearLimit: model(9999),
};
const memory = () => {
  const { rss, heapUsed, external, arrayBuffers } = process.memoryUsage();
  return { rss, heapUsed, external, arrayBuffers };
};
function execute(sim) {
  const max = memory();
  let active = 0,
    execution = 0;
  function sample() {
    const current = memory();
    for (const key of Object.keys(max))
      max[key] = Math.max(max[key], current[key]);
  }
  while (!sim.inspect().reason) {
    const start = clock(),
      state = sim.batch(25000);
    execution += clock() - start;
    active = Math.max(active, state.global.inFlight);
    sample();
  }
  const end = clock();
  const result = sim.result();
  const aggregated = clock();
  const text = canonical(result);
  const serialized = clock();
  const hash = createHash("sha256").update(text).digest("hex");
  const hashed = clock();
  const traces = sim.traces();
  const finish = clock();
  sample();
  verify(result);
  return {
    hash,
    events: result.processed,
    peakPending: result.peakPending,
    sampledActive: active,
    samples: result.observation.completed,
    traces: traces.length,
    queue: Math.max(...result.components.map((s) => s.maxDepth)),
    max,
    execution,
    aggregation: aggregated - end,
    serialization: serialized - aggregated,
    sha256: hashed - serialized,
    traceCopy: finish - hashed,
    finish,
  };
}
const workloads = [];
for (const [name, manifest] of Object.entries(fixtures)) {
  const runs = [];
  let sim;
  for (let index = 0; index < 4; index++) {
    await yieldThread();
    global.gc();
    const start = clock();
    if (!sim) sim = new Simulation(manifest, 256);
    else sim.reset();
    const setup = clock() - start;
    const { finish, ...stats } = execute(sim);
    const total = finish - start;
    const retained = memory();
    sim.reset();
    await yieldThread();
    global.gc();
    runs.push({
      index,
      setup,
      total,
      ...stats,
      retained,
      afterReset: memory(),
    });
  }
  assert.equal(new Set(runs.map((r) => r.hash)).size, 1);
  const median = (key) =>
    runs
      .slice(1)
      .map((r) => r[key])
      .sort((a, b) => a - b)[1];
  console.log(
    name,
    runs[0].events,
    median("execution"),
    median("aggregation"),
    median("total"),
    runs[0].peakPending,
    runs[0].queue,
    runs[0].samples,
  );
  workloads.push({ name, manifest, runs });
}
writeFileSync(
  "docs/audits/data/stress.json",
  JSON.stringify({ identity, workloads }, null, 2),
);
