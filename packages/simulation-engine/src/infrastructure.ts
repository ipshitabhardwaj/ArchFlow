import {
  parseChaos,
  type Graph,
  type GraphNode,
  type Chaos,
  type Fault,
} from "@archflow/contracts";
import { Stream, streamSeed } from "./random.js";
import type { Gauge } from "./models.js";
type Resource = {
  n: GraphNode;
  gauge: Gauge;
  mode: string;
  epoch: number;
  lru: Set<number>;
  expiry: Map<number, number>;
  fills: Map<number, unknown>;
  routes: Map<string, number>;
  interrupts: Map<number, () => void>;
};
type Counts = {
  roots: number;
  attempts: number;
  success: number;
  failed: number;
  rejected: number;
  timedOut: number;
  retries: number;
  accepted: number;
  acked: number;
  dead: number;
  redelivered: number;
};
type Change = {
  at: number;
  target: string;
  event: string;
  detail: number | null;
};
type Interval = {
  from: number;
  to: number;
  offered: number;
  success: number;
  failed: number;
  rejected: number;
  timeouts: number;
  retries: number;
  attempts: number;
  throughput: number;
  pass: boolean | null;
  jobs: number;
  backlog: number;
  states: ReturnType<Infrastructure["states"]>;
};
export class Infrastructure {
  readonly plan: Chaos;
  private changes: Change[] = [];
  private omitted = 0;
  private active = new Map<string, Fault>();
  private rng = new Map<string, Stream>();
  private down = new Set<string>();
  private streak = new Map<string, number>();
  private since = new Map<string, number>();
  private schedule: {
    at: number;
    f: Fault;
    phase: "fail" | "restart" | "restore";
  }[] = [];
  private check = Infinity;
  private evaluate = Infinity;
  private complete = Infinity;
  private cooldown = 0;
  private delta = 0;
  private count = 1;
  private removed = 0;
  private first: number | null = null;
  private restoredAt: number | null = null;
  private last = 0;
  private area = 0;
  private saturated = 0;
  private decisions = 0;
  private exposed = 0;
  private diverted = 0;
  private maxQueue = 0;
  private maxJobs = 0;
  private bins: Interval[] = [];
  private from: number;
  private previous: Counts | null = null;
  private bounds: number[];
  private disruptedMs = 0;
  private successes = 0;
  private lost = 0;
  constructor(
    private g: Graph,
    raw: unknown,
    private nodes: Map<string, Resource>,
    seeds: Set<number>,
    private mayStart: () => boolean,
  ) {
    const p = (this.plan = parseChaos(g, raw)),
      { duration, warmup } = g.workload;
    this.from = warmup;
    const bounds = new Set<number>([warmup, duration]);
    for (let t = warmup + p.recovery.bin; t < duration; t += p.recovery.bin)
      bounds.add(t);
    for (const f of p.faults) {
      const end = f.start + f.duration;
      this.schedule.push(
        { at: f.start, f, phase: "fail" },
        { at: end + f.restart, f, phase: "restore" },
      );
      if (f.restart) this.schedule.push({ at: end, f, phase: "restart" });
      if (f.kind === "loss" || f.kind === "errors") {
        const seed = streamSeed(g.seed + "/chaos/" + f.id);
        if (seeds.has(seed)) throw Error("Fault stream collision");
        seeds.add(seed);
        this.rng.set(f.id, new Stream(seed));
      }
    }
    for (const { at } of this.schedule)
      if (at > warmup && at < duration) bounds.add(at);
    this.bounds = [...bounds].sort((a, b) => a - b);
    const priority = { restore: 0, restart: 1, fail: 2 };
    this.schedule.sort(
      (a, b) =>
        a.at - b.at ||
        priority[a.phase] - priority[b.phase] ||
        (a.f.id < b.f.id ? -1 : 1),
    );
    if (p.health) this.check = p.health.interval;
    if (p.scale) {
      this.count = p.scale.min;
      this.evaluate = p.scale.interval;
      this.sync(nodes.get(p.scale.target)!, 0);
    }
  }
  next() {
    return Math.min(
      this.schedule[0]?.at ?? Infinity,
      this.check,
      this.evaluate,
      this.complete,
    );
  }
  fault(id: string) {
    return this.active.get(id);
  }
  draw(f: Fault) {
    return this.rng.get(f.id)!.uniform() < f.value;
  }
  unavailable(id: string) {
    return this.active.get(id)?.kind === "outage";
  }
  capacity(s: Resource) {
    if (!("slots" in s.n)) return 0;
    const id = s.n.id,
      f = this.fault(id);
    if (f?.kind === "outage") return 0;
    if (f?.kind === "capacity") return f.value;
    return s.n.slots * (this.plan.scale?.target === id ? this.count : 1);
  }
  sync(s: Resource, t: number) {
    const a = s.gauge;
    a.integrate(t);
    a.slots = Math.max(a.active, this.capacity(s));
  }
  eligible(id: string) {
    return !this.down.has(id);
  }
  routed(id: string, excluded: boolean) {
    if (this.unavailable(id)) this.exposed++;
    else if (excluded) this.diverted++;
  }
  log(at: number, target: string, event: string, detail: number | null = null) {
    if (this.changes.length < 512)
      this.changes.push({ at, target, event, detail });
    else this.omitted++;
  }
  private integrate(t: number) {
    const p = this.plan.scale;
    if (p) {
      const a = this.nodes.get(p.target)!.gauge;
      this.area += (t - this.last) * (this.count + Math.abs(this.delta));
      if (
        this.capacity(this.nodes.get(p.target)!) > 0 &&
        a.active >= this.capacity(this.nodes.get(p.target)!)
      )
        this.saturated += t - this.last;
    }
    this.last = t;
  }
  private refresh(s: Resource, t: number) {
    this.sync(s, t);
    const a = s.gauge;
    while (a.active < this.capacity(s) && a.fifo.size) {
      if (!this.mayStart()) break;
      const [id, item] = a.fifo.entries().next().value!;
      a.fifo.delete(id);
      item.start();
    }
  }
  control(t: number) {
    const { health: h, scale: p } = this.plan;
    const event = this.schedule[0];
    if (event?.at === t) {
      this.schedule.shift();
      const { f, phase } = event,
        id = f.target,
        s = this.nodes.get(id);
      if (phase === "fail") this.first ??= t;
      if (phase === "restore" && !this.schedule.length) this.restoredAt = t;
      this.log(t, id, phase + " " + f.id + " " + f.kind);
      if (phase === "restart") return;
      if (phase === "restore") this.active.delete(id);
      else this.active.set(id, f);
      if (f.kind === "outage") this.since.set(id, t);
      if (!s) return;
      if (s.n.kind === "cache" && phase === "fail") {
        s.epoch++;
        s.lru.clear();
        s.expiry.clear();
        s.fills.clear();
      }
      if ("slots" in s.n) {
        if (phase === "fail" && f.work === "interrupt")
          for (const cancel of [...s.interrupts.values()]) cancel();
        this.refresh(s, t);
      }
      return;
    }
    if (h && this.check === t) {
      this.check += h.interval;
      const ids = new Set(
        this.g.edges.filter((e) => e.port === "backend").map((e) => e.to),
      );
      for (const id of ids) {
        const failing = this.unavailable(id);
        if (failing === this.down.has(id)) {
          this.streak.delete(id);
          continue;
        }
        const n = (this.streak.get(id) ?? 0) + 1;
        if (n >= (failing ? h.failures : h.passes)) {
          if (failing) this.down.add(id);
          else this.down.delete(id);
          this.streak.delete(id);
          this.log(
            t,
            id,
            failing ? "excluded" : "eligible",
            t - (this.since.get(id) ?? t),
          );
        } else this.streak.set(id, n);
      }
      return;
    }
    if (!p) throw Error("Unknown control");
    const s = this.nodes.get(p.target)!;
    if (t === this.complete) {
      this.log(
        t,
        p.target,
        this.delta > 0 ? "started" : "removed",
        Math.abs(this.delta),
      );
      if (this.delta > 0) this.count += this.delta;
      else this.removed -= this.delta;
      this.delta = 0;
      this.complete = Infinity;
      this.refresh(s, t);
      return;
    }
    this.evaluate += p.interval;
    if (this.delta || t < this.cooldown || this.unavailable(p.target)) return;
    const q = s.gauge.fifo.size;
    const d =
      q >= p.up
        ? Math.min(p.max - this.count, p.step)
        : q <= p.down
          ? -Math.min(this.count - p.min, p.step)
          : 0;
    if (!d) return;
    this.delta = d;
    this.decisions++;
    this.complete = t + (d > 0 ? p.startup : p.drain);
    this.cooldown = t + p.cooldown;
    if (d < 0) {
      this.count += d;
      this.refresh(s, t);
    }
    this.log(t, p.target, d > 0 ? "starting" : "draining", Math.abs(d));
  }
  states(t: number) {
    const rows = [];
    for (const s of this.nodes.values()) {
      const id = s.n.id,
        f = this.fault(id),
        scaled = this.plan.scale?.target === id;
      const state =
        f?.kind === "outage"
          ? t > f.start + f.duration
            ? "recovering"
            : "unavailable"
          : f
            ? "degraded"
            : "healthy";
      rows.push({
        id,
        state,
        eligible: this.eligible(id),
        slots: this.capacity(s),
        busy: s.gauge.active,
        queue: s.gauge.fifo.size,
        breaker: s.n.kind === "breaker" ? s.mode : "",
        instances: scaled ? this.count : null,
        pending: scaled ? Math.max(0, this.delta) : 0,
        draining: scaled ? Math.max(0, -this.delta) : 0,
        routes: Object.fromEntries(s.routes),
      });
    }
    return rows;
  }
  advance(t: number, c: Counts) {
    this.integrate(t);
    while (this.bounds.length && this.bounds[0]! <= t) {
      const end = this.bounds.shift()!,
        prev = this.previous;
      this.previous = { ...c };
      if (!prev) continue;
      const d = (k: keyof Counts) => c[k] - prev[k],
        dt = end - this.from,
        success = d("success"),
        failed = d("failed"),
        rejected = d("rejected"),
        timeouts = d("timedOut"),
        exits = success + failed + rejected + timeouts,
        throughput = (success * 1000) / dt;
      const r = this.plan.recovery,
        pass = exits
          ? success / exits >= r.success && throughput >= r.throughput
          : r.throughput > 0
            ? false
            : null;
      const states = this.states(end);
      if (this.active.size) {
        this.disruptedMs += dt;
        this.successes += success;
        this.lost += exits - success;
      }
      this.bins.push({
        from: this.from,
        to: end,
        offered: d("roots"),
        success,
        failed,
        rejected,
        timeouts,
        retries: d("retries"),
        attempts: d("attempts"),
        throughput,
        pass,
        jobs: c.accepted - c.acked - c.dead,
        backlog: states.reduce((v, s) => v + s.queue, 0),
        states,
      });
      this.from = end;
    }
  }
  record(c: Counts) {
    let q = 0;
    for (const s of this.nodes.values()) q += s.gauge.fifo.size;
    this.maxQueue = Math.max(q, this.maxQueue);
    this.maxJobs = Math.max(this.maxJobs, c.accepted - c.acked - c.dead);
  }
  report(now: number, complete: boolean) {
    const { scale: p, faults, recovery: r } = this.plan;
    const restored = faults.length
      ? Math.max(...faults.map((f) => f.start + f.duration + f.restart))
      : Infinity;
    let streak = 0,
      recovered: number | null = null,
      breach = 0,
      degraded = 0,
      good = 0,
      unknown = 0,
      relapses = 0;
    for (const b of this.bins) {
      const dt = b.to - b.from;
      if (b.pass === true) good += dt;
      else if (b.pass === false) {
        breach += dt;
        if (b.success > 0) degraded += dt;
      } else unknown += dt;
      if (b.from < restored || dt !== r.bin) continue;
      if (b.pass) streak++;
      else {
        if (streak >= r.sustain) relapses++;
        streak = 0;
      }
      if (streak >= r.sustain && recovered === null) recovered = b.to;
    }
    return {
      plan: {
        ...this.plan,
        faults: this.plan.faults.map((f) => ({ ...f })),
        health: this.plan.health && { ...this.plan.health },
        scale: p && { ...p },
        recovery: { ...r },
      },
      transitions: this.changes.map((e) => ({ ...e })),
      omitted: this.omitted,
      bins: this.bins.map((b) => ({
        ...b,
        states: b.states.map((s) => ({ ...s, routes: { ...s.routes } })),
      })),
      onset: this.first,
      restoration: this.restoredAt,
      recovered,
      recoveryMs: recovered === null ? null : recovered - restored,
      relapses,
      violationMs: breach,
      degradedMs: degraded,
      noSuccessBreachMs: breach - degraded,
      unknownMs: unknown,
      availability:
        complete && !unknown && good + breach ? good / (good + breach) : null,
      disruptedMs: this.disruptedMs,
      disruptedThroughput: this.disruptedMs
        ? (this.successes * 1000) / this.disruptedMs
        : null,
      lost: this.lost,
      maxQueue: this.maxQueue,
      maxJobs: this.maxJobs,
      exposed: this.exposed,
      diverted: this.diverted,
      decisions: this.decisions,
      removed: this.removed,
      instanceMs: this.area,
      modeledCost: p ? (this.area * p.unitCost) / 1000 : null,
      saturatedMs: p ? this.saturated : null,
      now,
    };
  }
}
export type Resilience = ReturnType<Infrastructure["report"]>;
