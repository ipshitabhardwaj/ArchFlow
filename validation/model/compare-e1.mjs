// Compare committed E1 predictions with measured E1 results against the tolerances in
// docs/validation/phase-8-preregistration.md section 6. Usage:
//   node validation/model/compare-e1.mjs <e1-predictions.json> <e1-measured.json> [--out file.json]
import { readFileSync, writeFileSync } from "node:fs";

const [predPath, measPath] = process.argv.slice(2);
const outIdx = process.argv.indexOf("--out");
const pred = JSON.parse(readFileSync(predPath, "utf8"));
const meas = JSON.parse(readFileSync(measPath, "utf8"));

const T975 = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447 };
function stat(xs) {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd =
    n > 1
      ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1))
      : 0;
  const h = n > 1 ? ((T975[n - 1] ?? 1.96) * sd) / Math.sqrt(n) : 0;
  return { mean, lo: mean - h, hi: mean + h, n };
}
const fractions = [...new Set(meas.runs.map((r) => r.fraction))].sort(
  (a, b) => a - b,
);
const measured = fractions.map((f) => {
  const rs = meas.runs.filter((r) => r.fraction === f);
  return {
    fraction: f,
    rate: rs[0].rate,
    throughput: stat(rs.map((r) => r.successPerS)),
    p50: stat(rs.map((r) => r.latencyMs.p50)),
    p95: stat(rs.map((r) => r.latencyMs.p95)),
    p99: stat(rs.map((r) => r.latencyMs.p99)),
    rejected: stat(rs.map((r) => r.rejectedFraction)),
  };
});
const rel = (a, b) => Math.abs(a - b) / b;
function saturation(rows, get) {
  const base = get(rows[0]);
  const hit = rows.find((r) => get(r) > 3 * base);
  return hit ? hit.rate : null;
}
const report = {
  measuredFile: measPath,
  predictionsFile: predPath,
  variants: {},
};
for (const v of Object.keys(pred.variants)) {
  const P = pred.variants[v];
  const rows = measured.map((m) => {
    const p = P.find((x) => x.fraction === m.fraction);
    const thrOk =
      rel(p.throughput.mean, m.throughput.mean) <= 0.05 ||
      (p.throughput.mean >= m.throughput.lo &&
        p.throughput.mean <= m.throughput.hi);
    return {
      fraction: m.fraction,
      rate: m.rate,
      throughput: {
        sim: p.throughput.mean,
        real: m.throughput.mean,
        relErr: rel(p.throughput.mean, m.throughput.mean),
        ok: thrOk,
      },
      p50: {
        sim: p.p50.mean,
        real: m.p50.mean,
        relErr: rel(p.p50.mean, m.p50.mean),
        ok: rel(p.p50.mean, m.p50.mean) <= 0.15,
      },
      p95: {
        sim: p.p95.mean,
        real: m.p95.mean,
        relErr: rel(p.p95.mean, m.p95.mean),
        ok: rel(p.p95.mean, m.p95.mean) <= 0.25,
      },
      p99: {
        sim: p.p99.mean,
        real: m.p99.mean,
        relErr: rel(p.p99.mean, m.p99.mean),
        reportedOnly: true,
      },
      rejection: {
        sim: p.rejectedFraction.mean,
        real: m.rejected.mean,
        ok: Math.abs(p.rejectedFraction.mean - m.rejected.mean) <= 0.02,
      },
    };
  });
  const maj = (k) => rows.filter((r) => r[k].ok).length;
  const simSat = saturation(
    P.map((x, i) => ({ rate: measured[i].rate, p95: x.p95.mean })),
    (r) => r.p95,
  );
  const realSat = saturation(
    measured.map((m) => ({ rate: m.rate, p95: m.p95.mean })),
    (r) => r.p95,
  );
  report.variants[v] = {
    rows,
    agreeCounts: {
      total: rows.length,
      throughput: maj("throughput"),
      p50: maj("p50"),
      p95: maj("p95"),
      rejection: maj("rejection"),
    },
    saturationRate: {
      sim: simSat,
      real: realSat,
      ok: simSat && realSat ? rel(simSat, realSat) <= 0.1 : false,
    },
  };
}
const f = (x, d = 1) => (x == null ? "n/a" : x.toFixed(d));
for (const [v, r] of Object.entries(report.variants)) {
  console.log(`\n== ${v} ==`);
  console.log(
    "rate  thr sim/real (err%)   p50 sim/real (err%)   p95 sim/real (err%)   rej sim/real   ok[thr,p50,p95,rej]",
  );
  for (const x of r.rows)
    console.log(
      `${String(x.rate).padStart(4)}  ${f(x.throughput.sim)}/${f(x.throughput.real)} (${f(x.throughput.relErr * 100)})  ${f(x.p50.sim)}/${f(x.p50.real)} (${f(x.p50.relErr * 100, 0)})  ${f(x.p95.sim)}/${f(x.p95.real)} (${f(x.p95.relErr * 100, 0)})  ${f(x.rejection.sim * 100)}%/${f(x.rejection.real * 100)}%  ${[x.throughput.ok, x.p50.ok, x.p95.ok, x.rejection.ok].map((b) => (b ? "Y" : "n")).join("")}`,
    );
  console.log(
    "agree (of",
    r.agreeCounts.total + "):",
    JSON.stringify(r.agreeCounts),
  );
  console.log(
    "saturation (P95 > 3x lowest-load P95): sim",
    r.saturationRate.sim,
    "real",
    r.saturationRate.real,
  );
}
if (outIdx > 0)
  writeFileSync(
    process.argv[outIdx + 1],
    JSON.stringify(report, null, 2) + "\n",
  );
