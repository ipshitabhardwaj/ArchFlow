import { capacity, verdict, assess } from "./analysis";
import { diagnose } from "./diagnose";
import { keys, summary, compare, comparable } from "./stats";
import { labels, type Trial, type Spec } from "./model";
export const nameOf = (s: Spec) =>
  [s.name, ...s.axes.map((a) => a.axis + "=" + a.value)].join(" · ");
export const notes =
  "Simulation only. Rates use observed virtual seconds. Exit fractions include successful, rejected, failed and timed-out logical exits. Latency uses successful exits only. Censored roots remain open. Job delay uses acknowledged jobs. Station utilization and depth are time integrals. Statistics summarize valid runs, including means of run percentiles. Two-sided 95% t intervals assume independent seeds. Paired differences use overlapping seeds and compatible external inputs only. A common workload does not pair all internal randomness. All requested seeds must pass point targets including success. Costs are input assumptions. Capacity is discrete. Findings are hypotheses. First-seed traces and series are bounded.";
export function report(list: Trial[]) {
  const a = list[0]!;
  return {
    version: 1,
    notes,
    labels,
    capacity: capacity(list),
    runs: list.map((t) => ({
      ...t,
      title: nameOf(t.spec),
      objective: verdict(t),
      comparable: comparable(a, t),
      results: t.reps.map((r) => ({
        seed: r.seed,
        objective: assess(t.spec.slo, r),
        findings: diagnose(t.spec, r),
      })),
      metrics: keys.map((k) => ({
        metric: labels[k],
        ...summary(t, k),
        ...compare(a, t, k),
      })),
    })),
  };
}
function escape(s: unknown) {
  return String(s ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
function cell(v: unknown) {
  const s = typeof v === "object" && v ? JSON.stringify(v) : String(v ?? "");
  return (
    '"' +
    (typeof v === "string" && /^[\s]*[=+@-]/.test(s) ? "'" : "") +
    s.replaceAll('"', '""') +
    '"'
  );
}
export function exportText(list: Trial[], format: string) {
  const data = report(list);
  if (format === "json") return JSON.stringify(data);
  const head = [
    "Experiment",
    "Status",
    "SLO",
    "Comparable",
    "Metric",
    "Valid",
    "Mean",
    "Median",
    "SD",
    "Min",
    "Max",
    "95% CI",
    "Delta",
    "Change %",
    "Paired",
  ];
  const rows = data.runs.flatMap((t) =>
    t.metrics.map((m) => [
      t.title,
      t.status,
      t.objective,
      t.comparable,
      m.metric,
      m.valid,
      m.mean,
      m.median,
      m.sd,
      m.min,
      m.max,
      m.ci,
      m.delta,
      m.percent,
      m.paired,
    ]),
  );
  const detail = data.runs.map((t) => ({
    id: t.id,
    created: t.created,
    status: t.status,
    error: t.error,
    spec: t.spec,
    results: t.results,
    replications: t.reps.map(({ trace, series, ...r }) => r),
  }));
  if (format === "csv")
    return [
      [...head, "Run ID"],
      ...rows.map((r, i) => [...r, data.runs[Math.floor(i / keys.length)]!.id]),
      ["Definitions", notes],
      ["Capacity", data.capacity],
      ...detail.flatMap(({ replications, ...t }) => [
        ["Experiment", t],
        ...replications.map((r) => ["Seed", t.id, r]),
      ]),
    ]
      .map((r) => r.map(cell).join(","))
      .join("\r\n");
  return (
    "<!doctype html><meta charset=utf-8><title>ArchFlow experiments</title><style>@page{size:landscape}body{font:12px system-ui}table{border-collapse:collapse;width:100%}td,th{padding:4px;border:1px solid #aaa;overflow-wrap:anywhere;max-width:140px}pre{white-space:pre-wrap;overflow-wrap:anywhere}tr{break-inside:avoid}</style><h1>ArchFlow · Experiment evidence</h1><p>" +
    notes +
    "</p><p>Baseline " +
    escape(aTitle(data)) +
    "</p><table>" +
    [head, ...rows]
      .map(
        (r) =>
          "<tr>" +
          r
            .map(
              (v) =>
                "<td>" +
                escape(typeof v === "object" && v ? JSON.stringify(v) : v) +
                "</td>",
            )
            .join("") +
          "</tr>",
      )
      .join("") +
    "</table><h2>Tested capacity</h2><pre>" +
    escape(JSON.stringify(data.capacity, null, 2)) +
    "</pre>" +
    detail
      .map(
        (t) =>
          "<h2>" +
          escape(nameOf(t.spec)) +
          "</h2><pre>" +
          escape(JSON.stringify(t, null, 2)) +
          "</pre>",
      )
      .join("")
  );
}
function aTitle(data: ReturnType<typeof report>) {
  return data.runs[0]?.title;
}
export function download(text: string, ext: string) {
  const url = URL.createObjectURL(
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = "archflow." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
