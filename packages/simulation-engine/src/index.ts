export * from "./distributed.js";
export type { Resilience } from "./infrastructure.js";
import {
  parseManifest,
  type Snapshot,
  type ScheduledEvent,
  type SimulationEvent,
  type StopReason,
  type Observation,
} from "@archflow/contracts";
import { Station } from "./station.js";
import { Scheduler, advanceTime } from "./scheduler.js";
import { streams, type Stream } from "./random.js";
import { counts, Latencies, averages, visits, ratio } from "./metrics.js";
import { Traces } from "./trace.js";
export type { Trace } from "./trace.js";
export const engineVersion = "0.1.1";
export type State =
  | "ready"
  | "running"
  | "paused"
  | "completed"
  | "cancelled"
  | "limited"
  | "invalid";
type Root = {
  arrival: number;
  since: number;
  node: string;
  phase: "network" | "waiting" | "active";
};
type Edge = Snapshot["architecture"]["edges"][number];

class Run {
  state: State = "ready";
  reason: StopReason | null = null;
  error: string | null = null;
  readonly heap: Scheduler;
  readonly trace: Traces;
  readonly live = new Map<number, Root>();
  readonly edges = new Map<string, Edge>();
  readonly stations = new Map<string, Station>();
  readonly traffic: Stream;
  readonly global = counts();
  readonly window = counts();
  readonly latency = new Latencies();
  last: SimulationEvent[] = [];
  processed = 0;
  initial: number | null = null;
  transit = 0;
  constructor(
    readonly m: Snapshot,
    limit: number,
    traceFromMs: number,
  ) {
    this.heap = new Scheduler(m.limits.maxPending ?? 100001);
    this.trace = new Traces(limit, traceFromMs);
    const rng = streams(m);
    this.traffic = rng.get(m.workload.source)!;
    for (const e of m.architecture.edges) this.edges.set(e.from, e);
    for (const n of m.architecture.nodes)
      if (n.kind !== "client")
        this.stations.set(
          n.id,
          new Station(n, rng.get(n.id)!, m.workload.warmupMs),
        );
    this.scheduleArrival(this.nextArrival(0, 0), 1);
  }
  nextArrival(index: number, now: number) {
    const w = this.m.workload;
    const gap = 1000 / w.ratePerSecond;
    if (w.arrivals === "poisson")
      return advanceTime(now, this.traffic.exponential(gap));
    const at = index * gap;
    if (index && at <= now) throw new Error("Arrival did not advance");
    return at;
  }
  scheduleArrival(at: number, id: number) {
    if (at < this.m.workload.durationMs)
      this.heap.schedule("arrival", at, id, this.m.workload.source);
  }
  get time() {
    return this.reason === "horizon"
      ? this.m.workload.durationMs
      : this.heap.now;
  }
  stop(reason: StopReason) {
    this.reason = reason;
    this.state =
      reason === "horizon"
        ? "completed"
        : reason === "cancelled"
          ? "cancelled"
          : reason === "invalidState"
            ? "invalid"
            : "limited";
  }
  checkBoundary() {
    const e = this.heap.peek();
    if (!e || e.atMs >= this.m.workload.durationMs) this.stop("horizon");
    else if (this.processed >= this.m.limits.maxEvents) this.stop("maxEvents");
    else if (
      e.kind === "arrival" &&
      this.live.size >= this.m.limits.maxInFlight
    )
      this.stop("maxInFlight");
  }
  emit(e: ScheduledEvent, observation: Observation, requestId = e.requestId) {
    const item: SimulationEvent = {
      atMs: e.atMs,
      nodeId: e.nodeId,
      sequence: e.sequence,
      requestId,
      ordinal: this.last.length,
      ...observation,
    };
    this.last.push(item);
    this.trace.record(item);
  }
  route(e: ScheduledEvent, r: Root, edge: Edge, at: number) {
    r.phase = "network";
    r.node = edge.to;
    r.since = e.atMs;
    this.transit++;
    this.heap.schedule("delivery", at, e.requestId, edge.to);
    this.emit(e, { kind: "routed", to: edge.to, delayMs: edge.delayMs });
  }
  start(
    e: ScheduledEvent,
    s: Station,
    id: number,
    finish: number,
    measured: boolean,
  ) {
    const r = this.live.get(id)!;
    const waitMs = e.atMs - r.since;
    r.phase = "active";
    r.since = e.atMs;
    s.active++;
    if (measured) {
      s.measured.starts++;
      s.measured.waitMs += waitMs;
    }
    this.heap.schedule("serviceCompleted", finish, id, e.nodeId);
    this.emit(e, { kind: "started", waitMs }, id);
  }
  count(key: keyof ReturnType<typeof counts>, measured: boolean) {
    this.global[key]++;
    if (measured) this.window[key]++;
  }
  // Preflight every timestamp and reservation before removing the event.
  advance() {
    this.last = [];
    this.checkBoundary();
    if (this.reason) return;
    const e = this.heap.peek()!;
    const { atMs: t, nodeId, requestId: id, kind } = e;
    const measured = t >= this.m.workload.warmupMs;
    const edge = kind === "delivery" ? undefined : this.edges.get(nodeId);
    const station = this.stations.get(nodeId);
    const root = this.live.get(id);
    if (
      kind !== "arrival" &&
      (!station ||
        !root ||
        root.node !== nodeId ||
        root.phase !== (kind === "delivery" ? "network" : "active"))
    )
      throw new Error("Stale request event");
    const next = kind === "arrival" ? this.nextArrival(id, t) : Infinity;
    const starts =
      kind === "delivery"
        ? station!.available
        : kind === "serviceCompleted" && station!.depth > 0;
    const needed =
      Number(!!edge) +
      Number(starts) +
      Number(next < this.m.workload.durationMs);
    if (this.heap.size - 1 + needed > this.heap.limit)
      return this.stop("maxPending");
    if (
      measured &&
      kind === "serviceCompleted" &&
      !edge &&
      this.latency.size >= (this.m.limits.maxSamples ?? 1000000)
    )
      return this.stop("maxSamples");
    const delivery = edge ? advanceTime(t, edge.delayMs) : 0;
    const finish = starts ? advanceTime(t, station!.sample()) : 0;

    if (measured) this.initial ??= this.live.size;
    this.heap.pop();
    this.processed++;
    if (kind === "arrival") {
      this.count("generated", measured);
      const r: Root = { arrival: t, since: t, node: nodeId, phase: "network" };
      this.live.set(id, r);
      this.emit(e, { kind: "arrived" });
      this.scheduleArrival(next, id + 1);
      this.route(e, r, edge!, delivery);
    } else {
      const s = station!,
        r = root!,
        v = s.measured;
      s.integrate(t);
      if (kind === "delivery") {
        this.transit--;
        r.since = t;
        this.emit(e, { kind: "delivered" });
        if (measured) v.arrivals++;
        if (!starts && s.depth >= s.node.queueCapacity) {
          if (measured) v.rejections++;
          this.count("dropped", measured);
          this.live.delete(id);
          this.emit(e, { kind: "rejected", reason: "queueFull" });
        } else {
          if (measured) v.admissions++;
          if (starts) this.start(e, s, id, finish, measured);
          else {
            r.phase = "waiting";
            s.enqueue(id);
            if (measured) v.queued++;
            this.emit(e, { kind: "queued", depth: s.depth });
          }
        }
      } else {
        const serviceMs = t - r.since;
        s.active--;
        if (measured) {
          v.completions++;
          v.serviceMs += serviceMs;
        }
        this.emit(e, { kind: "served", serviceMs });
        if (edge) this.route(e, r, edge, delivery);
        else {
          this.count("completed", measured);
          if (measured) this.latency.add(t - r.arrival);
          this.live.delete(id);
          this.emit(e, { kind: "completed" });
        }
        if (starts) this.start(e, s, s.dequeue(), finish, measured);
      }
      s.integrate(t);
      if (
        s.active < 0 ||
        s.active > s.capacity ||
        s.depth < 0 ||
        s.depth > s.node.queueCapacity
      )
        throw new Error("Station capacity invariant");
    }
    const g = this.global;
    if (
      g.generated !==
      this.live.size + g.completed + g.dropped + g.failed + g.cancelled
    )
      throw new Error("Conservation invariant");
    this.checkBoundary();
  }
  inspect() {
    const next = this.heap.peek();
    return {
      state: this.state,
      reason: this.reason,
      error: this.error,
      nowMs: this.time,
      processed: this.processed,
      pending: this.heap.size,
      peakPending: this.heap.peak,
      next: next ? { ...next } : null,
      global: { ...this.global, inFlight: this.live.size },
      transit: this.transit,
    };
  }
  result() {
    const elapsedMs = Math.max(0, this.time - this.m.workload.warmupMs);
    const reached = this.time >= this.m.workload.warmupMs;
    const components = [...this.stations.values()].map((s) =>
      s.report(this.time, elapsedMs),
    );
    const total = visits();
    for (const s of components)
      for (const k of Object.keys(total) as (keyof typeof total)[])
        total[k] += s[k];
    const w = this.window;
    const exits = w.completed + w.dropped + w.failed;
    return {
      engineVersion,
      manifest: this.m,
      ...this.inspect(),
      complete: this.reason === "horizon",
      components,
      observation: {
        elapsedMs,
        initialInFlight: this.initial ?? (reached ? this.live.size : 0),
        ...w,
        finalInFlight: reached ? this.live.size : 0,
        offeredPerSecond: ratio(w.generated * 1000, elapsedMs),
        throughput: ratio(w.completed * 1000, elapsedMs),
        errorRate: ratio(w.failed + w.dropped, exits),
        dropRate: ratio(w.dropped, exits),
        latency: this.latency.summary(),
        ...averages(total),
      },
    };
  }
}

// Serialize only the data subset v1 accepts. Avoid invoking getters or toJSON.
// Bound traversal before the contracts decoder enforces the UTF-8 byte limit.
function encodeData(input: unknown) {
  let remaining = 8192;
  function encode(v: unknown, depth: number): string {
    if (--remaining < 0 || depth > 8)
      throw new RangeError("Excessive manifest structure");
    if (typeof v === "number" && Number.isFinite(v)) return JSON.stringify(v);
    if (typeof v === "string" && v.length <= 64) return JSON.stringify(v);
    if (!v || typeof v !== "object")
      throw new TypeError("Expected manifest data");
    const array = Array.isArray(v);
    const keys = Reflect.ownKeys(v);
    if (keys.length > (array ? 257 : 16))
      throw new RangeError("Excessive manifest fields");
    const fields: string[] = [];
    for (const key of keys) {
      if (array && key === "length") continue;
      if (
        typeof key !== "string" ||
        key.length > 64 ||
        (array && key !== String(fields.length))
      )
        throw new TypeError("Invalid manifest key");
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (!d?.enumerable || !("value" in d))
        throw new TypeError("Expected data property");
      fields.push(
        (array ? "" : JSON.stringify(key) + ":") + encode(d.value, depth + 1),
      );
    }
    if (array && fields.length !== v.length)
      throw new TypeError("Sparse array");
    return array ? "[" + fields.join(",") + "]" : "{" + fields.join(",") + "}";
  }
  return encode(input, 0);
}

export class Simulation {
  #runState: Run;
  readonly manifest: Snapshot;
  constructor(
    input: Snapshot,
    private readonly traceLimit = 0,
    private readonly traceFromMs = 0,
  ) {
    this.manifest = parseManifest(encodeData(input));
    if (
      !Number.isFinite(traceFromMs) ||
      traceFromMs < 0 ||
      traceFromMs > this.manifest.workload.durationMs
    )
      throw new RangeError("Invalid trace start");
    this.#runState = new Run(this.manifest, traceLimit, traceFromMs);
    Object.freeze(this);
  }
  get state() {
    return this.#runState.state;
  }
  inspect() {
    return this.#runState.inspect();
  }
  /** Detached instantaneous gauges without sorting the latency samples. */
  occupancy() {
    return Array.from(this.#runState.stations, ([id, s]) => ({
      id,
      active: s.active,
      depth: s.depth,
      capacity: s.capacity,
      rejections: s.measured.rejections,
    }));
  }
  result() {
    return this.#runState.result();
  }
  traces() {
    return this.#runState.trace.snapshot();
  }
  observations() {
    return this.#runState.last.map((e) => ({ ...e }));
  }
  reset() {
    this.#runState = new Run(this.manifest, this.traceLimit, this.traceFromMs);
  }
  pause() {
    if (!this.#runState.reason) this.#runState.state = "paused";
  }
  resume() {
    if (this.state === "paused") this.#runState.state = "running";
  }
  cancel() {
    if (!this.#runState.reason) this.#runState.stop("cancelled");
  }
  step() {
    return this.batch(1);
  }
  observe(at: number) {
    const r = this.#runState;
    if (
      !Number.isFinite(at) ||
      at < 0 ||
      at > this.manifest.workload.durationMs ||
      at > (r.heap.peek()?.atMs ?? Infinity) ||
      at < r.heap.now
    )
      throw Error("Outside current state interval");
    const { global: c } = r.inspect();
    return {
      at,
      generated: c.generated,
      completed: c.completed,
      rejected: c.dropped,
      timeouts: 0,
      retries: 0,
      jobs: 0,
      active: c.inFlight,
      stations: Array.from(r.stations, ([id, s]) => ({
        id,
        busy: s.active,
        depth: s.depth,
        util: s.report(at, Math.max(0, at - this.manifest.workload.warmupMs))
          .utilization,
        keys: 0,
        mode: "",
      })),
    };
  }
  nextTime() {
    return this.#runState.heap.peek()?.atMs ?? Infinity;
  }
  batch(size: number, until = Infinity) {
    if (!Number.isSafeInteger(size) || size < 1)
      throw new RangeError("Expected a positive batch size");
    const r = this.#runState;
    if (!r.reason && r.state !== "paused") {
      r.state = "running";
      try {
        for (let i = 0; i < size && !r.reason; i++) {
          if (
            until < this.manifest.workload.durationMs &&
            (r.heap.peek()?.atMs ?? Infinity) >= until
          )
            break;
          r.advance();
        }
      } catch (error) {
        r.error = String(error);
        r.stop("invalidState");
      }
    }
    return r.inspect();
  }
  run() {
    this.batch(this.manifest.limits.maxEvents);
    return this.result();
  }
}
export type Result = ReturnType<Simulation["result"]>;
export function canonical(result: Result) {
  return JSON.stringify(result, (_, v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v))
      return Object.fromEntries(
        Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    return v;
  });
}
