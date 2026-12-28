// E1 predictions from an isolated component measurement. Usage (from the repository root, after `pnpm build`):
//   node validation/model/e1.mjs validation/results/components-<id>.json [--seeds 30] [--seconds 150] [--warmup 30] [--out file]
// Parameters come ONLY from the components file; nothing is fitted to end-to-end results (docs/validation/phase-8-preregistration.md,
// sections 3 and 8 and addenda A and B). Two variants are produced and neither may change after the first prediction is committed.
import { readFileSync, writeFileSync } from "node:fs";
import { parseGraph } from "@archflow/contracts";
import { Distributed } from "@archflow/simulation-engine";

const arg = (k, d) => {
  const i = process.argv.indexOf("--" + k);
  return i < 0 ? d : process.argv[i + 1];
};
const file = process.argv[2];
if (!file)
  throw new Error("usage: node validation/model/e1.mjs <components.json>");
const c = JSON.parse(readFileSync(file, "utf8"));
const seeds = Number(arg("seeds", 30));
const seconds = Number(arg("seconds", 150));
const warmup = Number(arg("warmup", 30));
const cfg = c.appConfig;
const transport = c.transportRoundTripMs.mean;
const dbMean = c.databaseTime.meanMs;
const appTotal = c.appServiceTime.meanMs;
const appOwn = Math.max(0.05, appTotal - dbMean);
const capacityReal = (cfg.workers / appTotal) * 1000; // workers / mean worker-hold time, requests/s
const fractions = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.3];
const exp = (meanMs) => ({ kind: "exponential", meanMs });

const edge = (from, to, delay = 0) => ({
  from,
  to,
  port: "next",
  input: "call",
  delay,
  weight: 1,
});
const base = (rate, seed) => ({
  version: 2,
  semantics: "distributed-v2",
  seed,
  nodes: [],
  edges: [],
  workload: {
    duration: seconds * 1000,
    warmup: warmup * 1000,
    keys: 100,
    skew: 1,
    writes: 0,
    segments: [{ at: 0, kind: "poisson", rate, end: rate, count: 1 }],
  },
  retry: {
    deadline: 0,
    timeout: 0,
    retries: 0,
    base: 5,
    cap: 100,
    jitter: 0,
    on: [],
  },
  limits: {
    events: 50000000,
    pending: 100000,
    operations: 10000000,
    live: 20000,
    samples: 1000000,
    traces: 0,
  },
});
const variants = {
  structural: (rate, seed) => {
    const g = base(rate, seed);
    g.nodes = [
      { kind: "source", id: "web" },
      {
        kind: "app",
        id: "app",
        slots: cfg.workers,
        waiting: cfg.queue,
        service: exp(appOwn),
      },
      {
        kind: "sql",
        id: "db",
        slots: cfg.dbPool,
        waiting: 10000,
        service: exp(dbMean),
        write: exp(dbMean),
      },
    ];
    g.edges = [edge("web", "app", transport), edge("app", "db")];
    return g;
  },
  collapsed: (rate, seed) => {
    const g = base(rate, seed);
    g.nodes = [
      { kind: "source", id: "web" },
      {
        kind: "app",
        id: "app",
        slots: cfg.workers,
        waiting: cfg.queue,
        service: exp(appTotal),
      },
    ];
    g.edges = [edge("web", "app", transport)];
    return g;
  },
};
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a) =>
  a.length > 1
    ? Math.sqrt(a.reduce((s, v) => s + (v - mean(a)) ** 2, 0) / (a.length - 1))
    : 0;
const ci = (a) => {
  const m = mean(a);
  const h = 1.96 * (sd(a) / Math.sqrt(a.length)); // normal approximation across seeds
  return { mean: m, lo: m - h, hi: m + h };
};

const out = {
  kind: "E1 simulator predictions (pre-registered)",
  engine: "distributed-v2.1",
  source: file,
  parameters: {
    transportMs: transport,
    appOwnMs: appOwn,
    dbMs: dbMean,
    appTotalMs: appTotal,
    appConfig: cfg,
    capacityEstimateReqPerS: capacityReal,
  },
  seeds,
  variants: {},
};
for (const [name, make] of Object.entries(variants)) {
  out.variants[name] = [];
  for (const f of fractions) {
    const rate = Math.round(capacityReal * f);
    const runs = [];
    for (let s = 0; s < seeds; s++) {
      const g = parseGraph(make(rate, 1000 + s));
      const r = new Distributed(g).run();
      if (r.reason !== "horizon")
        throw new Error(
          `run stopped early (${r.reason}) at rate ${rate}; raise limits`,
        );
      runs.push({
        throughput: r.throughput,
        p50: r.latency.p50Ms,
        p95: r.latency.p95Ms,
        p99: r.latency.p99Ms,
        rejectedFraction: r.window.roots
          ? r.window.rejected / r.window.roots
          : 0,
      });
    }
    const col = (k) => ci(runs.map((x) => x[k]));
    out.variants[name].push({
      fraction: f,
      rate,
      throughput: col("throughput"),
      p50: col("p50"),
      p95: col("p95"),
      p99: col("p99"),
      rejectedFraction: col("rejectedFraction"),
    });
    console.log(
      name,
      `rate ${rate}/s`,
      "thr",
      col("throughput").mean.toFixed(1),
      "p95",
      col("p95").mean.toFixed(1),
      "ms",
      "rej",
      (col("rejectedFraction").mean * 100).toFixed(1) + "%",
    );
  }
}
const dest = arg("out", null);
if (dest) writeFileSync(dest, JSON.stringify(out, null, 2));
