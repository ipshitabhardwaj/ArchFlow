// Test-only list calendar. Reconstruct statistics retrospectively from visit intervals.
import type { Manifest } from "@archflow/contracts";
export function reference(m: Manifest, releaseFirst = false) {
  const { durationMs: H, warmupMs: B, ratePerSecond } = m.workload;
  const stages: {
    id: string;
    delay: number;
    ms: number;
    slots: number;
    limit: number;
  }[] = [];
  let id = m.workload.source;
  for (const _ of m.architecture.edges) {
    const link = m.architecture.edges.find((e) => e.from === id)!;
    id = link.to;
    const n = m.architecture.nodes.find((s) => s.id === id)!;
    if (!n || n.kind === "client" || n.service.kind !== "fixed")
      throw Error("requires fixed service");
    stages.push({
      id,
      delay: link.delayMs,
      ms: n.service.ms,
      slots: n.kind === "sql" ? n.connections : n.workers,
      limit: n.queueCapacity,
    });
  }
  type Visit = {
    root: number;
    arrival: number;
    start?: number;
    end?: number;
    rejected?: boolean;
    waited?: boolean;
  };
  const visits = stages.map(() => [] as Visit[]);
  const born: number[] = [],
    finished = new Map<number, number>(),
    dropped = new Map<number, number>();
  const log: (string | number)[][] = [];
  const events: { time: number; action: () => void; release: boolean }[] = [];
  function plan(time: number, action: () => void, release = false) {
    events.push({ time, action, release });
  }
  let now = 0,
    processed = 0;
  function spawn() {
    const root = born.push(now);
    log.push(["arrived", root, m.workload.source, now]);
    const next = root * (1000 / ratePerSecond);
    if (next < H) plan(next, spawn);
    send(root, 0);
  }
  function send(root: number, i: number) {
    const s = stages[i]!,
      all = visits[i]!;
    // Select the oldest unstarted visit by a linear search through full history.
    function begin(v: Visit) {
      v.start = now;
      log.push(["started", v.root, s.id, now, now - v.arrival]);
      plan(
        now + s.ms,
        () => {
          v.end = now;
          log.push(["served", v.root, s.id, now, s.ms]);
          if (i + 1 === stages.length) finished.set(v.root, now);
          else send(v.root, i + 1);
          const head = all.find((x) => x.waited && x.start === undefined);
          if (head) begin(head);
        },
        true,
      );
    }
    plan(now + s.delay, () => {
      log.push(["delivered", root, s.id, now]);
      const v: Visit = { root, arrival: now };
      const busy = all.filter(
        (x) => x.start !== undefined && x.end === undefined,
      ).length;
      const waiting = all.filter(
        (x) => x.waited && x.start === undefined,
      ).length;
      all.push(v);
      if (busy < s.slots) begin(v);
      else if (waiting < s.limit) {
        v.waited = true;
        log.push(["queued", root, s.id, now, waiting + 1]);
      } else {
        v.rejected = true;
        dropped.set(root, now);
        log.push(["rejected", root, s.id, now]);
      }
    });
  }
  plan(0, spawn);
  while (events.length) {
    events.sort(
      (a, b) =>
        a.time - b.time ||
        (releaseFirst ? Number(b.release) - Number(a.release) : 0),
    );
    if (events[0]!.time >= H) break;
    const e = events.shift()!;
    now = e.time;
    e.action();
    processed++;
  }
  const overlap = (start: number, end = H) =>
    Math.max(0, end - Math.max(B, start));
  const mean = (xs: number[]) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const inWindow = (x: number) => x >= B;
  const lat = [...finished]
    .filter(([, t]) => inWindow(t))
    .map(([n, t]) => t - born[n - 1]!)
    .sort((a, b) => a - b);
  const rank = (p: number) =>
    lat.find((_, i) => (i + 1) * 100 >= p * lat.length) ?? null;
  const losses = [...dropped.values()].filter(inWindow).length;
  const fraction = losses + lat.length ? losses / (losses + lat.length) : null;
  function metrics(xs: Visit[]) {
    const arrivals = xs.filter((v) => inWindow(v.arrival)),
      accepted = arrivals.filter((v) => !v.rejected);
    const started = xs.filter(
        (v) => v.start !== undefined && inWindow(v.start),
      ),
      done = xs.filter((v) => v.end !== undefined && inWindow(v.end));
    return {
      arrivals: arrivals.length,
      admissions: accepted.length,
      rejections: arrivals.length - accepted.length,
      starts: started.length,
      completions: done.length,
      meanWaitMs: mean(started.map((v) => v.start! - v.arrival)),
      meanServiceMs: mean(done.map((v) => v.end! - v.start!)),
      probabilityWait: accepted.length
        ? accepted.filter((v) => v.waited).length / accepted.length
        : null,
    };
  }
  const pooled = metrics(visits.flat());
  const generated = born.filter(inWindow).length;
  return {
    log,
    latencies: born
      .map((t, i) => (finished.get(i + 1) ?? dropped.get(i + 1) ?? NaN) - t)
      .map((x) => (Number.isNaN(x) ? null : x)),
    result: {
      processed,
      reason: "horizon",
      pending: events.length,
      nowMs: H,
      global: {
        generated: born.length,
        completed: finished.size,
        dropped: dropped.size,
        inFlight: born.length - finished.size - dropped.size,
      },
      observation: {
        generated,
        completed: lat.length,
        dropped: losses,
        offeredPerSecond: (1000 * generated) / (H - B),
        throughput: (1000 * lat.length) / (H - B),
        dropRate: fraction,
        errorRate: fraction,
        meanWaitMs: pooled.meanWaitMs,
        meanServiceMs: pooled.meanServiceMs,
        probabilityWait: pooled.probabilityWait,
        latency: {
          meanMs: mean(lat),
          p50Ms: rank(50),
          p95Ms: rank(95),
          p99Ms: rank(99),
          maxMs: lat.at(-1) ?? null,
        },
      },
      components: visits.map((xs, i) => {
        const busy = xs.reduce(
          (sum, v) =>
            sum + (v.start === undefined ? 0 : overlap(v.start, v.end)),
          0,
        );
        const waiting = xs.reduce(
          (sum, v) => sum + (v.waited ? overlap(v.arrival, v.start) : 0),
          0,
        );
        return {
          ...metrics(xs),
          id: stages[i]!.id,
          meanDepth: waiting / (H - B),
          utilization: busy / ((H - B) * stages[i]!.slots),
          meanPopulation: (busy + waiting) / (H - B),
        };
      }),
    },
  };
}
