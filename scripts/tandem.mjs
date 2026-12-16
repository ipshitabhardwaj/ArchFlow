import { Simulation } from "@archflow/simulation-engine";
import { verify, digest, identity } from "./headless.mjs";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const cells = [],
  rows = [];
const lambda = 60;
for (const rates of [
  [80, 120, 120],
  [120, 80, 120],
  [120, 120, 80],
  [100, 100, 100],
]) {
  const manifest = {
    version: 1,
    semantics: "serial-v1",
    architecture: {
      version: 1,
      nodes: [
        { kind: "client", id: "a" },
        ...rates.map((mu, i) => ({
          kind: "app",
          id: "b" + i,
          workers: 1,
          queueCapacity: 100000,
          service: { kind: "exponential", meanMs: 1000 / mu },
        })),
      ],
      edges: rates.map((_, i) => ({
        kind: "request",
        from: i ? "b" + (i - 1) : "a",
        to: "b" + i,
        delayMs: 0,
      })),
    },
    workload: {
      version: 1,
      source: "a",
      arrivals: "poisson",
      ratePerSecond: lambda,
      durationMs: 2100000,
      warmupMs: 300000,
    },
    limits: { maxEvents: 2000000, maxInFlight: 100000 },
  };
  const runs = [];
  for (let seed = 101; seed <= 110; seed++) {
    const r = new Simulation({ ...manifest, seed }).run();
    verify(r);
    assert.equal(r.global.dropped, 0);
    runs.push({
      seed,
      fingerprint: digest(r),
      events: r.processed,
      drops: r.global.dropped,
      maxDepth: Math.max(...r.components.map((c) => c.maxDepth)),
      metrics: [
        r.observation.throughput,
        r.observation.latency.meanMs,
        ...r.components.flatMap((s) => [
          s.utilization,
          s.meanWaitMs,
          s.meanPopulation,
        ]),
      ],
    });
  }
  const targets = [
    ["exits/s", lambda, 0.01],
    ["residence ms", rates.reduce((a, m) => a + 1000 / (m - lambda), 0), 0.05],
    ...rates.flatMap((m, i) => [
      ["u" + (i + 1), lambda / m, 0.01],
      ["wait" + (i + 1) + " ms", (1000 * lambda) / (m * (m - lambda)), 0.05],
      ["L" + (i + 1), lambda / (m - lambda), 0.05],
    ]),
  ];
  for (const [i, [metric, expected, tolerance]] of targets.entries()) {
    const values = runs.map((r) => r.metrics[i]);
    assert.ok(values.every(Number.isFinite));
    const mean = values.reduce((x, y) => x + y, 0) / 10;
    const se = Math.sqrt(values.reduce((x, y) => x + (y - mean) ** 2, 0) / 90);
    const absolute = metric.startsWith("u"),
      error = Math.abs(mean - expected),
      relative = error / expected;
    rows.push({
      rates,
      metric,
      expected,
      mean,
      se,
      relative,
      tolerance,
      absolute,
      pass: (absolute ? error : relative) <= tolerance,
    });
  }
  cells.push({ rates, manifest, runs });
  console.log(rates, rows.slice(-10)[0]);
}
if (!process.argv.includes("--check"))
  writeFileSync(
    "docs/audits/data/tandem.json",
    JSON.stringify({ identity, cells, rows }, null, 2),
  );
if (!process.argv.includes("--check"))
  writeFileSync(
    "docs/audits/data/tandem.md",
    [
      "# Tandem results",
      "",
      "| Service rates/s | Metric | Expected | Mean | SE | Relative error | Limit | Verdict |",
      "|---|---|---:|---:|---:|---:|---:|---|",
      ...rows.map(
        (r) =>
          "| " +
          [
            r.rates.join("/"),
            r.metric,
            r.expected.toPrecision(6),
            r.mean.toPrecision(6),
            r.se.toPrecision(4),
            (100 * r.relative).toFixed(4) + "%",
            r.absolute ? "0.01 abs" : 100 * r.tolerance + "%",
            r.pass ? "Pass" : "Fail",
          ].join(" | ") +
          " |",
      ),
    ].join("\n"),
  );
assert.deepEqual(
  rows.filter((r) => !r.pass),
  [],
);
console.log(rows.length, "checks passed");
