import { Distributed, Simulation } from "@archflow/simulation-engine";
import { parseManifest } from "@archflow/contracts";
import {
  hash,
  limits,
  times,
  type Spec,
  type Rep,
  type Row,
  type Sample,
  type Station,
} from "./model";
export function cost({ manifest: m, cost: p }: Spec) {
  if (!p) return null;
  return (m.version === 1 ? m.architecture.nodes : m.nodes).reduce(
    (v, n) =>
      v +
      (n.kind === "app"
        ? p.instance + p.slot * ("workers" in n ? n.workers : n.slots)
        : n.kind === "sql"
          ? p.sql * ("connections" in n ? n.connections : n.slots)
          : n.kind === "worker"
            ? p.worker * n.slots
            : n.kind === "cache"
              ? p.key * n.capacity
              : 0),
    0,
  );
}
const ratio = (a: number, b: number) => (b ? a / b : null);
function rows(sim: Simulation) {
  const out: Row[] = [];
  for (const t of sim.traces()) {
    const log = (at: number, node: string, event: string) =>
      out.push({
        root: t.id,
        op: t.id,
        parent: 0,
        attempt: 1,
        at,
        node,
        event,
      });
    log(t.arrivalMs, t.visits[0]!, "read");
    for (const x of t.intervals) {
      log(x.startMs, x.nodeId, x.kind);
      if (x.endMs != null) log(x.endMs, x.nodeId, x.kind + " end");
    }
    if (t.outcome !== "inFlight")
      log(
        t.intervals.at(-1)!.endMs!,
        t.visits.at(-1)!,
        "logical " + (t.outcome === "completed" ? "success" : "rejected"),
      );
  }
  return out;
}
export async function execute(
  s: Spec,
  seed: number,
  retain = true,
): Promise<Rep> {
  const m = { ...s.manifest, seed },
    { warm, duration } = times(m);
  const sim =
    m.version === 2
      ? new Distributed(m, s.chaos)
      : new Simulation(parseManifest(JSON.stringify(m)), retain ? 64 : 0, warm);
  const series: Sample[] = [];
  const n = m.version === 1 ? m.architecture.nodes.length : m.nodes.length;
  const max = Math.min(limits.samples, Math.floor(4096 / n));
  const step = Math.max(s.interval, duration / (max - 3));
  const points = new Set([warm, duration]);
  if (retain)
    for (let i = 0; i < max - 2 && i * step < duration; i++)
      points.add(i * step);
  for (const t of [...points].sort((a, b) => a - b)) {
    while (!sim.inspect().reason && (sim.nextTime() < t || t === duration))
      sim.batch(4096, t);
    if (sim.inspect().reason && sim.inspect().reason !== "horizon") break;
    if (retain) series.push(sim.observe(t));
  }
  const r = sim.result(),
    v2 = "window" in r;
  const w = v2 ? r.window : r.observation;
  const [ok, no, late] =
    "success" in w
      ? [w.success, w.rejected, w.timedOut]
      : [w.completed, w.dropped, 0];
  const exits = ok + no + late + w.failed,
    l = v2 ? r.latency : r.observation.latency;
  const stations: Station[] = v2
    ? r.components.map((c) => ({
        id: c.id,
        kind: c.kind,
        slots: c.slots,
        active: c.active,
        depth: c.queued,
        util: c.utilization,
        mean: c.meanDepth,
        wait: c.meanWait,
        admitted: c.counts.admitted ?? 0,
        full: c.counts.full ?? 0,
        metrics: c.counts,
      }))
    : r.components.map((c) => ({
        id: c.id,
        kind: r.manifest.architecture.nodes.find((n) => n.id === c.id)!.kind,
        slots: c.capacity,
        active: c.active,
        depth: c.depth,
        util: c.utilization,
        mean: c.meanDepth,
        wait: c.meanWaitMs,
        admitted: c.admissions,
        full: c.rejections,
        metrics: {},
      }));
  const sum = (k: string) =>
    stations.reduce((v, c) => v + (c.metrics[k] ?? 0), 0);
  const peak = (k: "util" | "mean" | "wait") => {
    const a = stations.flatMap((c) => c[k] ?? []);
    return a.length ? Math.max(...a) : null;
  };
  const jobs = stations.some((c) => c.kind === "worker");
  const trace = retain
    ? sim instanceof Simulation
      ? rows(sim)
      : v2
        ? r.trace
        : []
    : [];
  const reason = r.reason ?? "invalidState";
  const z = v2 ? r.resilience : undefined;
  return {
    ...(z
      ? { resilience: retain ? z : { ...z, bins: [], transitions: [] } }
      : {}),
    seed,
    reason,
    status:
      reason === "horizon"
        ? "completed"
        : reason === "invalidState" || reason === "precision"
          ? "failed"
          : "limited",
    identity: await hash(v2 ? { ...r, trace: [], omitted: 0 } : r),
    events: r.processed,
    stations,
    series,
    trace: trace.slice(0, limits.events),
    omitted: (v2 ? r.omitted : 0) + Math.max(0, trace.length - limits.events),
    cut: step > s.interval,
    metrics: {
      offered: v2 ? r.offered : r.observation.offeredPerSecond,
      throughput: v2 ? r.throughput : r.observation.throughput,
      mean: l.meanMs,
      p50: l.p50Ms,
      p95: l.p95Ms,
      p99: l.p99Ms,
      success: ratio(ok, exits),
      rejection: ratio(no, exits),
      failure: ratio(w.failed, exits),
      timeouts: v2 ? ratio(late, exits) : null,
      retry: v2 ? r.amplification : null,
      hit: ratio(sum("hits"), sum("hits") + sum("misses")),
      origin: stations.some((c) => c.kind === "cache") ? sum("origins") : null,
      background: v2 && jobs ? r.background : null,
      job: v2 ? r.meanJobMs : null,
      backlog: v2 && jobs ? r.stock.jobs : null,
      flight: v2 ? r.stock.roots : r.global.inFlight,
      busy: peak("util"),
      depth: peak("mean"),
      wait: peak("wait"),
      cost: cost(s),
      availability: z?.availability ?? null,
      violation: z?.violationMs ?? null,
      degraded: z?.degradedMs ?? null,
      recovery: z?.recoveryMs ?? null,
      disruption: z?.disruptedThroughput ?? null,
      loss: z?.disruptedMs ? z.lost : null,
      queuePeak: z?.maxQueue ?? null,
      jobPeak: z && jobs ? z.maxJobs : null,
      diverted: z?.diverted ?? null,
      exposed: z?.exposed ?? null,
      scaledCost: z?.modeledCost ?? null,
      changes: z?.decisions ?? null,
      saturation: z?.saturatedMs ?? null,
      redelivery: v2 && jobs ? r.window.redelivered : null,
      calls: v2 ? ratio(r.window.operations, r.window.roots) : null,
    },
  };
}
