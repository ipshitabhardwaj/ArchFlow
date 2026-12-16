import type { Result, Trace } from "@archflow/simulation-engine";
import { fmt } from "./editor";
export const percent = (v: number | null | undefined) =>
  v == null ? "—" : fmt(v * 100) + "%";
export function saturation(r: Result) {
  return r.components.filter(
    (c) =>
      c.rejections > 0 ||
      ((c.utilization ?? 0) >= 0.95 && (c.meanDepth ?? 0) > 0),
  );
}
export function filterTraces(rows: Trace[], query: string, outcome: string) {
  return rows.filter(
    (t) =>
      (!outcome || t.outcome === outcome) &&
      (!query || String(t.id) === query.trim()),
  );
}
export function status(phase: string) {
  return (
    (
      {
        failure: "Worker failure",
        limited: "Resource limit",
        stepped: "Paused",
        idle: "Idle",
      } as Record<string, string>
    )[phase] ?? phase.slice(0, 1).toUpperCase() + phase.slice(1)
  );
}
