import { writeFileSync } from "node:fs";
import { Simulation } from "@archflow/simulation-engine";
import { verify, identity, digest } from "./headless.mjs";
import assert from "node:assert/strict";

function reference(c, lambda, mu) {
  const rho = lambda / (c * mu);
  assert.ok(rho > 0 && rho < 1);
  if (c === 1) {
    const W = 1 / (mu - lambda),
      Wq = rho / (mu - lambda);
    return {
      rho,
      Pwait: rho,
      Wms: 1000 * W,
      Wqms: 1000 * Wq,
      L: lambda * W,
      Lq: lambda * Wq,
    };
  }
  // Normalize the birth-death weights with a geometric tail at c.
  let term = 1,
    sum = 1;
  for (let k = 1; k < c; k++) {
    term *= lambda / (mu * k);
    sum += term;
  }
  const tail = (term * rho) / (1 - rho);
  const Pwait = tail / (tail + sum);
  const Wq = Pwait / (mu * c - lambda),
    W = Wq + 1 / mu;
  return {
    rho,
    Pwait,
    Wms: 1000 * W,
    Wqms: 1000 * Wq,
    L: lambda * W,
    Lq: lambda * Wq,
  };
}
function summarize(xs) {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const se = Math.sqrt(
    xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length * (xs.length - 1)),
  );
  return { mean, se };
}
const rows = [],
  cases = [];
for (const [c, lambda] of [
  [1, 20],
  [1, 70],
  [1, 90],
  [2, 70],
  [2, 150],
  [4, 140],
]) {
  const mu = c === 4 ? 50 : 100;
  const manifest = {
    version: 1,
    semantics: "serial-v1",
    seed: 1,
    architecture: {
      version: 1,
      nodes: [
        { kind: "client", id: "source" },
        {
          kind: "app",
          id: "station",
          workers: c,
          queueCapacity: 100000,
          service: { kind: "exponential", meanMs: 1000 / mu },
        },
      ],
      edges: [{ kind: "request", from: "source", to: "station", delayMs: 0 }],
    },
    workload: {
      version: 1,
      arrivals: "poisson",
      ratePerSecond: lambda,
      source: "source",
      durationMs: 3900000,
      warmupMs: 300000,
    },
    limits: { maxEvents: 2000000, maxInFlight: 100000 },
  };
  if (c === 4) {
    const original = structuredClone(manifest);
    original.workload.ratePerSecond = 280;
    original.architecture.nodes[1].service.meanMs = 10;
    const stopped = new Simulation(original).run();
    assert.equal(stopped.reason, "maxEvents");
    assert.equal(stopped.processed, 2000000);
    if (!process.argv.includes("--check"))
      writeFileSync(
        "docs/simulation/quota-stop.json",
        JSON.stringify(stopped, null, 2) + "\n",
      );
  }
  const runs = [];
  for (let seed = 1; seed <= 10; seed++) {
    const result = new Simulation({ ...manifest, seed }).run();
    verify(result);
    const {
      observation: o,
      components: [s],
    } = result;
    const metrics = {
      rho: s.utilization,
      Pwait: s.probabilityWait,
      Wms: o.latency.meanMs,
      Wqms: s.meanWaitMs,
      L: s.meanPopulation,
      Lq: s.meanDepth,
      little: (o.throughput * o.latency.meanMs) / 1000,
      littleQ: (s.starts * s.meanWaitMs) / o.elapsedMs,
    };
    assert.ok(Object.values(metrics).every(Number.isFinite));
    runs.push({
      seed,
      metrics,
      dropped: result.global.dropped,
      reason: result.reason,
      processed: result.processed,
      peakDepth: s.maxDepth,
      initial: o.initialInFlight,
      final: o.finalInFlight,
      fingerprint: digest(result),
    });
  }
  const stats = Object.fromEntries(
    Object.keys(runs[0].metrics).map((k) => [
      k,
      summarize(runs.map((r) => r.metrics[k])),
    ]),
  );
  const expected = {
    ...reference(c, lambda, mu),
    little: stats.little.mean,
    littleQ: stats.littleQ.mean,
  };
  for (const [metric, target] of Object.entries(expected)) {
    const { mean, se } =
      stats[metric === "little" ? "L" : metric === "littleQ" ? "Lq" : metric];
    const relative = Math.abs(mean - target) / target;
    const absolute = metric === "rho";
    const tolerance = absolute
      ? 0.01
      : metric.startsWith("little")
        ? 0.03
        : 0.05;
    const pass =
      (absolute ? Math.abs(mean - target) : relative) <= tolerance &&
      runs.every((r) => r.dropped === 0);
    rows.push({
      c,
      lambda,
      metric,
      target,
      mean,
      se,
      relative,
      tolerance,
      absolute,
      pass,
    });
  }
  cases.push({ manifest, runs, stats });
  console.log(
    "c=" + c + " lambda=" + lambda,
    stats.Wms,
    "drops",
    runs.reduce((n, r) => n + r.dropped, 0),
  );
}
if (!process.argv.includes("--check")) {
  writeFileSync(
    "docs/simulation/replicates.json",
    JSON.stringify({ identity, cases, rows }, null, 2) + "\n",
  );
  const table = [
    "# Analytical comparisons",
    "",
    "Means over ten seeds per cell. Rates are requests/s. W and Wq are in ms. Little and LittleQ compare measured products to integrated population and queue length. SE describes the observed column. See [replicates](replicates.json) for every measurement.",
    "",
    "| Scenario (c, λ) | Metric | Analytical expectation or product | Simulated result | SE | Relative error | Tolerance | Pass/Fail |",
    "|---|---|---:|---:|---:|---:|---:|---|",
  ];
  for (const r of rows)
    table.push(
      "| " +
        [
          r.c + ", " + r.lambda,
          r.metric,
          r.target.toPrecision(7),
          r.mean.toPrecision(7),
          r.se.toPrecision(4),
          (100 * r.relative).toFixed(4) + "%",
          r.absolute ? "0.01 abs" : 100 * r.tolerance + "%",
          r.pass ? "Pass" : "Fail",
        ].join(" | ") +
        " |",
    );
  writeFileSync("docs/simulation/comparison.md", table.join("\n") + "\n");
}
const failures = rows.filter((r) => !r.pass);
console.log(rows.length + " checks, " + failures.length + " failures");
assert.deepEqual(failures, []);
