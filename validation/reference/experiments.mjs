// Measurement driver for Phase 8. Subcommands:
//   node experiments.mjs components --base http://127.0.0.1:8081 [--rate 20] [--seconds 120]
//   node experiments.mjs loadcurve  --base http://127.0.0.1:8081 [--rates 20,100,200,300,400,500,20] [--seconds 40] [--drop 0.25]
//   node experiments.mjs e1         --base http://127.0.0.1:8081 [--capacity <req/s>] [--reps 5] [--rates a,b,c (exploratory)] [--seconds 150] [--warmup 30]
// Output goes to validation/results/ as JSON, with a machine fingerprint. Nothing here tunes a model.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.OUT ?? join(here, "..", "results");
const arg = (k, d) => {
  const i = process.argv.indexOf("--" + k);
  return i < 0 ? d : process.argv[i + 1];
};
const cmd = process.argv[2];
const base = arg("base", "http://127.0.0.1:8081");
const fingerprint = () => ({
  node: process.version,
  os: `${os.type()} ${os.release()} ${os.arch()}`,
  cpu: os.cpus()[0]?.model,
  cores: os.cpus().length,
  memGiB: Math.round(os.totalmem() / 2 ** 30),
  at: new Date().toISOString(),
});
// Control calls use a fresh connection: a reused keep-alive socket may have been closed by the server while idle.
const ctl = async (p) =>
  (await fetch(base + p, { headers: { connection: "close" } })).text();
const get = async (p) => JSON.parse(await ctl(p));
const load = (rate, seconds, warmup, seed, path = "/item/") => {
  const r = spawnSync(
    process.execPath,
    [
      join(here, "loadgen.mjs"),
      "--url",
      base + path,
      "--rate",
      String(rate),
      "--seconds",
      String(seconds),
      "--warmup",
      String(warmup),
      "--seed",
      String(seed),
    ],
    { encoding: "utf8", maxBuffer: 1 << 26 },
  );
  if (r.status !== 0)
    throw new Error("loadgen failed: " + r.stderr.slice(-400));
  return JSON.parse(r.stdout);
};
const save = (name, body) => {
  mkdirSync(out, { recursive: true });
  const f = join(out, `${name}-${Date.now()}.json`);
  writeFileSync(f, JSON.stringify(body, null, 2));
  console.log("wrote", f);
};

// ---- statistics (kept simple and inspectable) ----
const sorted = (a) => [...a].sort((x, y) => x - y);
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a) =>
  Math.sqrt(a.reduce((s, v) => s + (v - mean(a)) ** 2, 0) / (a.length - 1));
const nearest = (s, p) => s[Math.max(0, Math.ceil((p * s.length) / 100) - 1)];
const ks = (s, cdf) => {
  let d = 0;
  s.forEach((v, i) => {
    const f = cdf(v);
    d = Math.max(
      d,
      Math.abs(f - i / s.length),
      Math.abs(f - (i + 1) / s.length),
    );
  });
  return d;
};
const phi = (x) => {
  // standard normal CDF, Abramowitz-Stegun 7.1.26
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
};
export const describe = (samples) => {
  const s = sorted(samples.filter((v) => v > 0));
  const m = mean(s);
  const cv = sd(s) / m;
  const logs = s.map(Math.log);
  const mu = mean(logs);
  const sg = sd(logs);
  const dExp = ks(s, (v) => 1 - Math.exp(-v / m));
  const dLog = ks(s, (v) => phi((Math.log(v) - mu) / sg));
  return {
    n: s.length,
    meanMs: m,
    cv,
    p50: nearest(s, 50),
    p95: nearest(s, 95),
    p99: nearest(s, 99),
    ksExponential: dExp,
    ksLognormal: dLog,
    lognormal: { mu, sigma: sg },
    // Pre-registered rule: choose the family with the smaller KS distance; keep the empirical samples if both exceed 0.1.
    family:
      Math.min(dExp, dLog) > 0.1
        ? "empirical"
        : dExp <= dLog
          ? "exponential"
          : "lognormal",
  };
};

if (cmd === "components") {
  const rate = Number(arg("rate", 20));
  const seconds = Number(arg("seconds", 120));
  await ctl("/reset");
  const run = load(rate, seconds, 0, 7);
  const m = await get("/metrics");
  // Isolated transport measurement: the same path (load generator, proxy, HTTP) to an endpoint that does no work.
  await ctl("/reset");
  const transport = load(rate, Math.min(seconds, 60), 0, 8, "/healthz?k=");
  save("components", {
    kind: "isolated component measurement, low load, cache disabled",
    fingerprint: fingerprint(),
    appConfig: m.cfg,
    loadgen: run,
    note:
      m.cfg.cacheSize === 0
        ? undefined
        : "WARNING: cache was enabled; db times exclude hits",
    transportRoundTripMs: transport.latencyMs,
    transportRun: transport,
    appServiceTime: describe(m.serviceMs),
    databaseTime: describe(m.dbMs),
  });
} else if (cmd === "loadcurve") {
  // Load-dependence check of the isolated component times (Addendum D): the same two component measurements as `components`,
  // repeated at several offered rates in one session, ending with a repeat of the first rate to expose drift over time.
  const rates = arg("rates", "20,100,200,300,400,500,20")
    .split(",")
    .map(Number);
  const seconds = Number(arg("seconds", 40));
  const drop = Number(arg("drop", 0.25)); // fraction of the earliest samples discarded as warm-up
  const points = [];
  let order = 0;
  for (const rate of rates) {
    await ctl("/reset");
    const run = load(rate, seconds, 0, 200 + order);
    const m = await get("/metrics");
    const cut = (a) => a.slice(Math.floor(a.length * drop));
    const app = describe(cut(m.serviceMs));
    const db = describe(cut(m.dbMs));
    points.push({
      order: order++,
      rate,
      appConfig: m.cfg,
      samplesKept: m.serviceMs.length,
      loadgen: run,
      appServiceTime: app,
      databaseTime: db,
    });
    console.log(
      `rate ${rate}/s: app mean ${app.meanMs.toFixed(3)} ms (cv ${app.cv.toFixed(2)}), db mean ${db.meanMs.toFixed(3)} ms, client p50 ${run.latencyMs.p50?.toFixed(1)} ms, kept ${m.serviceMs.length}`,
    );
  }
  save("loadcurve", {
    kind: "component times versus offered rate",
    fingerprint: fingerprint(),
    seconds,
    dropFraction: drop,
    note: "samples are the earliest KEEP_SAMPLES of each run; the first dropFraction are discarded as warm-up",
    points,
  });
} else if (cmd === "e1") {
  const m0 = await get("/metrics");
  const mean0 = Number(arg("service-ms", NaN));
  const capacity = Number(
    arg("capacity", mean0 ? (m0.cfg.workers / mean0) * 1000 : NaN),
  );
  if (!(capacity > 0))
    throw new Error(
      "give --capacity <req/s> (from the components measurement: workers / mean service time) or --service-ms",
    );
  const reps = Number(arg("reps", 5));
  const seconds = Number(arg("seconds", 150));
  const warmup = Number(arg("warmup", 30));
  const explicitRates = arg("rates", null); // exploratory: absolute offered rates, NOT the registered design
  const fractions = explicitRates
    ? explicitRates.split(",").map((x) => Number(x) / capacity)
    : [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.3];
  const runs = [];
  for (const f of fractions)
    for (let k = 0; k < reps; k++) {
      await ctl("/reset");
      const rate = explicitRates
        ? Math.round(f * capacity)
        : Math.round(capacity * f);
      const r = load(rate, seconds, warmup, 100 + k);
      console.log(
        `rate ${rate}/s (x${f}) rep ${k + 1}/${reps}: success ${r.successPerS.toFixed(1)}/s p95 ${r.latencyMs.p95?.toFixed(1)} ms rejected ${(r.rejectedFraction * 100).toFixed(1)}%`,
      );
      runs.push({ fraction: f, rate, rep: k, ...r });
    }
  save("e1", {
    kind: explicitRates
      ? "E1 EXPLORATORY rates (not the registered design)"
      : "E1 load sweep (pre-registered)",
    fingerprint: fingerprint(),
    appConfig: m0.cfg,
    capacityEstimate: capacity,
    runs,
  });
} else if (cmd === "probe") {
  // Transport ceiling: the same path to an endpoint that does no work. E1 must not run unless this passes at 2x its top rate.
  const rate = Number(arg("rate", 2000));
  const seconds = Number(arg("seconds", 20));
  const r = load(rate, seconds, 5, 11, "/healthz?k=");
  const pass =
    r.successPerS >= 0.98 * rate &&
    r.latencyMs.p99 < 100 &&
    r.errors + r.timeouts === 0;
  console.log(
    JSON.stringify({
      probeRate: rate,
      achieved: r.successPerS,
      p99Ms: r.latencyMs.p99,
      errors: r.errors,
      timeouts: r.timeouts,
      pass,
    }),
  );
  save("probe", {
    kind: "transport ceiling probe",
    fingerprint: fingerprint(),
    run: r,
    pass,
  });
  if (!pass) process.exitCode = 1;
} else {
  console.log(
    "usage: node experiments.mjs components|probe|e1 --base <url> ...",
  );
  process.exit(2);
}
