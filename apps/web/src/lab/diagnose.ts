import type { Rep, Spec, Point } from "./model";
export function diagnose(s: Spec, r: Rep) {
  const findings: {
    id: string;
    title: string;
    evidence: string;
    test: Point | null;
  }[] = [];
  const m = s.manifest;
  for (const c of r.stations) {
    const id = c.id,
      counts = c.metrics;
    const add = (title: string, evidence: string, test: Point | null = null) =>
      findings.push({
        id,
        title,
        evidence,
        test:
          test && findings.some((f) => f.test?.axis === test.axis)
            ? null
            : test,
      });
    const scale = {
      axis:
        id +
        "." +
        (m.version === 2
          ? "slots"
          : c.kind === "app"
            ? "workers"
            : "connections"),
      value: c.slots * 2,
    };
    if (c.util != null && c.util >= 0.9)
      add(
        (
          {
            app: "Compute saturation",
            sql: "SQL connection saturation",
            worker: "Worker saturation",
          } as Record<string, string>
        )[c.kind] ?? "Dependency saturation",
        c.active +
          "/" +
          c.slots +
          " active at stop · " +
          (100 * c.util).toFixed(2) +
          "% busy · queue " +
          c.depth +
          " (mean " +
          c.mean?.toFixed(2) +
          ") · mean wait " +
          (c.wait?.toFixed(2) ?? "—") +
          " ms",
        scale,
      );
    if (c.full)
      add(
        c.kind === "bucket"
          ? "Rate-limiter rejection"
          : "Queue capacity exhaustion",
        c.full + " local refusals · " + c.admitted + " admitted",
        c.slots ? scale : null,
      );
    if (counts.blocked)
      add("Circuit-breaker rejection", counts.blocked + " blocked calls");
    if (c.kind === "worker" && c.depth)
      add(
        "Worker backlog",
        c.depth + " waiting at stop · " + c.slots + " workers",
        scale,
      );
    if (c.kind === "cache" && counts.origins) {
      const n = m.version === 2 ? m.nodes.find((n) => n.id === id) : null;
      const repeated =
        n?.kind === "cache" &&
        !n.coalesce &&
        counts.origins > 1 &&
        m.version === 2 &&
        m.workload.keys === 1;
      add(
        repeated ? "Possible single-key stampede" : "Cache origin pressure",
        counts.origins +
          " origin calls · " +
          counts.misses +
          " misses · " +
          (counts.shared ?? 0) +
          " coalesced",
        n?.kind === "cache" && !n.coalesce
          ? { axis: id + ".coalesce", value: 1 }
          : null,
      );
    }
    if (c.kind === "source" && (r.metrics.retry ?? 0) > 1)
      add(
        "Retry amplification",
        r.metrics.retry!.toFixed(3) + " attempts per window arrival",
        { axis: "retry limit", value: 0 },
      );
  }
  return findings;
}
