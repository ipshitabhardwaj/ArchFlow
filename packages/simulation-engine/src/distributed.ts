import {
  parseGraph,
  type Graph,
  type GraphNode,
  type Link,
} from "@archflow/contracts";
import { Scheduler, advanceTime } from "./scheduler.js";
import { Stream, streamSeed } from "./random.js";
import { Latencies, ratio } from "./metrics.js";
import { Router, Gauge } from "./models.js";
import { edgeId } from "@archflow/contracts";
import { Infrastructure } from "./infrastructure.js";
type Failure = Graph["retry"]["on"][number];
type Outcome = Failure | "success";
type Finish = (x: Outcome) => void;
type Context = {
  root: number;
  attempt: number;
  parent: number;
  op: number;
  key: number;
  write: boolean;
  expired: () => boolean;
};
type Note = {
  at: number;
  root: number;
  attempt: number;
  op: number;
  parent: number;
  node: string;
  event: string;
  key: number;
};
const counts = () => ({
  roots: 0,
  success: 0,
  failed: 0,
  rejected: 0,
  timedOut: 0,
  attempts: 0,
  settled: 0,
  returned: 0,
  timeouts: 0,
  retries: 0,
  exhausted: 0,
  recovered: 0,
  deadlines: 0,
  wastedMs: 0,
  children: 0,
  joined: 0,
  published: 0,
  accepted: 0,
  refused: 0,
  acked: 0,
  dead: 0,
  redelivered: 0,
  jobMs: 0,
  operations: 0,
  finished: 0,
});
type Counter = keyof ReturnType<typeof counts>;
const stock = (c: ReturnType<typeof counts>) => ({
  roots: c.roots - c.success - c.failed - c.rejected - c.timedOut,
  attempts: c.attempts - c.settled,
  downstream: c.attempts - c.returned,
  children: c.children - c.joined,
  jobs: c.accepted - c.acked - c.dead,
  operations: c.operations - c.finished,
});
function nodeState(n: GraphNode, links: Link[], warm: number) {
  const gauge = new Gauge("slots" in n ? n.slots : 0, warm);
  return {
    mode: "closed",
    epoch: 0,
    probes: 0,
    streak: 0,
    opened: 0,
    passed: 0,
    openMs: 0,
    last: 0,
    tokens: n.kind === "bucket" ? n.burst : 0,
    lru: new Set<number>(),
    expiry: new Map<number, number>(),
    fills: new Map<number, Finish[]>(),
    n,
    links,
    gauge,
    interrupts: new Map<number, () => void>(),
    router:
      "policy" in n
        ? new Router(
            links.filter((e) => e.port !== "write"),
            n.policy,
          )
        : null,
    measures: new Map<string, number>(),
    routes: new Map<string, number>(),
  };
}
type Model = ReturnType<typeof nodeState>;
export class Distributed {
  private readonly g: Graph;
  private readonly heap: Scheduler;
  private readonly actions = new Map<number, () => void>();
  private readonly nodes = new Map<string, Model>();
  private readonly streams = new Map<string, Stream>();
  private readonly source: string;
  private readonly all = counts();
  private readonly window = counts();
  private initial = stock(counts());
  private latency = new Latencies();
  private timeout = new Latencies();
  private now = 0;
  private scheduled = 0;
  private processed = 0;
  private stop: string | null = null;
  private notes: Note[] = [];
  private omitted = 0;
  private infra?: Infrastructure;
  private peak = 0;
  constructor(input: unknown, plan?: unknown) {
    const g = (this.g = parseGraph(input));
    this.source = g.nodes.find((n) => n.kind === "source")!.id;
    this.heap = new Scheduler(g.limits.pending);
    const seeds = new Set<number>();
    for (const n of g.nodes) {
      this.nodes.set(
        n.id,
        nodeState(
          n,
          g.edges.filter((e) => e.from === n.id),
          g.workload.warmup,
        ),
      );
      for (const role of [
        "arrival",
        "key",
        "class",
        "duration",
        "failure",
        "route",
        "jitter",
      ]) {
        const name = n.id + "/" + role,
          seed = streamSeed(g.seed + "/" + name);
        if (seeds.has(seed)) throw Error("Random stream collision");
        seeds.add(seed);
        this.streams.set(name, new Stream(seed));
      }
    }
    if (plan !== undefined)
      this.infra = new Infrastructure(g, plan, this.nodes, seeds, () => {
        if (this.pending >= g.limits.pending) this.stop ??= "pending";
        return !this.stop;
      });
    this.peak = this.pending;
    this.arrivals(0, 0);
  }
  private random(role: string, id = this.source) {
    return this.streams.get(id + "/" + role)!;
  }
  private get measured() {
    return this.now >= this.g.workload.warmup;
  }
  private inc(k: Counter, n = 1) {
    this.all[k] += n;
    if (this.measured) this.window[k] += n;
  }
  private mark(s: Model, k: string, value = 1) {
    if (this.measured) s.measures.set(k, (s.measures.get(k) ?? 0) + value);
  }
  private log(c: Context, node: string, event: string) {
    if (this.notes.length >= this.g.limits.traces) {
      this.omitted++;
      return;
    }
    const { op, root, attempt, parent, key } = c;
    this.notes.push({
      at: this.now,
      op,
      root,
      attempt,
      parent,
      key,
      node,
      event,
    });
  }
  private get pending() {
    return (
      this.heap.size +
      Number((this.infra?.next() ?? Infinity) < this.g.workload.duration)
    );
  }
  private after(delay: number, action: () => void) {
    const at = advanceTime(this.now, delay);
    if (this.pending >= this.g.limits.pending) {
      this.stop ??= "pending";
      return;
    }
    const id = ++this.scheduled;
    this.actions.set(id, action);
    this.heap.schedule("delivery", at, id, "dispatch");
    if (this.infra) this.peak = Math.max(this.peak, this.pending);
  }
  private arrivals(i: number, k: number) {
    const w = this.g.workload,
      s = w.segments[i];
    if (!s) return;
    const end = w.segments[i + 1]?.at ?? w.duration;
    const slope = (s.end - s.rate) / (end - s.at);
    let at = s.at;
    if (s.kind === "constant") at += (1000 * k) / s.rate;
    if (s.kind === "poisson")
      at = advanceTime(
        Math.max(this.now, s.at),
        this.random("arrival").exponential(1000 / s.rate),
      );
    if (s.kind === "ramp" && k) {
      const disc = s.rate ** 2 + 2000 * slope * k;
      at = disc <= 0 ? end : s.at + (2000 * k) / (s.rate + Math.sqrt(disc));
    }
    if (at >= end || (s.kind === "burst" && k >= s.count)) {
      this.arrivals(i + 1, 0);
      return;
    }
    this.after(at - this.now, () => {
      this.generate();
      if (!this.stop) this.arrivals(i, k + 1);
    });
  }
  private generate() {
    const { limits, workload: w } = this.g;
    if (stock(this.all).roots >= limits.live) {
      this.stop = "live";
      return;
    }
    this.inc("roots");
    const c: Context = {
      root: this.all.roots,
      attempt: 0,
      op: 0,
      parent: 0,
      key: Math.floor(this.random("key").uniform() ** w.skew * w.keys),
      write: this.random("class").uniform() < w.writes,
      expired: () => false,
    };
    this.log(c, this.source, c.write ? "write" : "read");
    this.attempt(c);
  }
  private attempt(c: Context) {
    const policy = this.g.retry,
      at = this.now;
    let terminal = false,
      current = 0,
      active = false;
    const settle = (x: Outcome) => {
      if (terminal) return;
      terminal = true;
      const key =
        x === "success"
          ? "success"
          : x === "timeout"
            ? "timedOut"
            : x === "failure"
              ? "failed"
              : "rejected";
      this.inc(key);
      this.log({ ...c, attempt: current }, this.source, "logical " + key);
      if (x === "success" && retry > 0) this.inc("recovered");
      if (this.measured && (x === "success" || x === "timeout")) {
        if (this.latency.size + this.timeout.size >= this.g.limits.samples) {
          this.stop ??= "samples";
          return;
        }
        (x === "success" ? this.latency : this.timeout).add(this.now - at);
      }
    };
    let retry = 0;
    if (policy.deadline)
      this.after(policy.deadline, () => {
        if (terminal) return;
        this.inc("deadlines");
        if (active) {
          this.inc("settled");
          this.inc("timeouts");
          active = false;
        }
        settle("timeout");
      });
    const start = () => {
      if (terminal) return;
      if (retry) this.inc("retries");
      this.inc("attempts");
      current = this.all.attempts;
      active = true;
      const attempt = current;
      const ctx = {
        ...c,
        attempt,
        expired: () => terminal || attempt !== current || !active,
      };
      this.log(ctx, this.source, "attempt");
      const finish: Finish = (x) => {
        if (ctx.expired()) return;
        active = false;
        this.inc("settled");
        if (x === "timeout") {
          this.inc("timeouts");
          this.log(ctx, this.source, "timeout");
        }
        if (x !== "success" && policy.on.includes(x)) {
          if (retry < policy.retries) {
            const delay =
              Math.min(policy.cap, policy.base * 2 ** retry++) *
              (1 - policy.jitter * this.random("jitter").uniform());
            this.log(ctx, this.source, "retry in " + delay + " ms");
            this.after(delay, start);
            return;
          }
          if (policy.retries) this.inc("exhausted");
        }
        settle(x);
      };
      if (policy.timeout) this.after(policy.timeout, () => finish("timeout"));
      this.call(ctx, this.source, (x) => {
        this.inc("returned");
        finish(x);
      });
    };
    start();
  }
  private travel(c: Context, e: Link, done: Finish) {
    this.log(c, e.from, e.port + " → " + e.to);
    const fault = this.infra?.fault(edgeId(e));
    if (
      fault?.kind === "disconnect" ||
      (fault?.kind === "loss" && this.infra!.draw(fault))
    ) {
      this.after(e.delay, () => {
        this.log(c, e.from, "delivery failed");
        done("failure");
      });
    } else
      this.after(e.delay + (fault?.kind === "delay" ? fault.value : 0), () =>
        this.call(c, e.to, done),
      );
  }
  private serve(
    s: Model,
    c: Context,
    waiting: number,
    service: Extract<GraphNode, { slots: number }>["service"],
    failure: number,
    done: Finish,
  ) {
    const {
        gauge: a,
        n: { id },
      } = s,
      at = this.now;
    a.integrate(at);
    const start = () => {
      const fault = this.infra?.fault(id);
      const began = this.now;
      a.integrate(this.now);
      a.active++;
      this.mark(s, "starts");
      this.mark(s, "waitMs", this.now - at);
      this.log(c, id, "start");
      const d =
        (fault?.kind === "slow" ? fault.value : 1) *
        (service.kind === "fixed"
          ? service.ms
          : this.random("duration", id).exponential(service.meanMs));
      const canInterrupt = this.infra && s.n.kind === "worker";
      const release = (interrupted = false) => {
        if (canInterrupt && !s.interrupts.delete(c.op)) return;
        a.integrate(this.now);
        a.active--;
        this.infra?.sync(s, this.now);
        if (interrupted) {
          this.mark(s, "interrupted");
          this.mark(s, "interruptedMs", this.now - began);
          this.log(c, id, "interrupted");
          done("failure");
          return;
        }
        this.mark(s, "served");
        this.mark(s, "serviceMs", d);
        this.log(c, id, "release");
        if (c.expired()) this.inc("wastedMs", d);
        const item = a.fifo.entries().next().value;
        if (item && a.active < (this.infra?.capacity(s) ?? a.slots)) {
          a.fifo.delete(item[0]);
          item[1].start();
        }
        const failed =
          fault?.kind === "errors"
            ? this.infra!.draw(fault)
            : this.random("failure", id).uniform() < failure;
        if (!failed) this.mark(s, c.write ? "writes" : "reads");
        done(failed ? "failure" : "success");
      };
      if (canInterrupt) s.interrupts.set(c.op, () => release(true));
      this.after(d, release);
    };
    if (a.active < (this.infra?.capacity(s) ?? a.slots)) {
      this.mark(s, "admitted");
      start();
    } else if (a.fifo.size < waiting) {
      this.mark(s, "admitted");
      this.mark(s, "enqueued");
      this.log(c, id, "queued");
      a.fifo.set(c.op, { at, start });
    } else {
      this.mark(s, "full");
      done("rejected");
    }
  }
  private canDispatch() {
    if (
      this.all.operations >= this.g.limits.operations ||
      stock(this.all).operations >= 50000
    ) {
      this.stop ??= "operations";
      return false;
    }
    return true;
  }
  private call(p: Context, id: string, finish: Finish) {
    if (!this.canDispatch()) return;
    this.inc("operations");
    const c = { ...p, parent: p.op, op: this.all.operations };
    const s = this.nodes.get(id)!,
      { n, links } = s;
    this.mark(s, "calls");
    this.log(c, id, "enter");
    let returned = false;
    const done: Finish = (x) => {
      if (returned) throw Error("Double return");
      returned = true;
      this.inc("finished");
      this.mark(s, x);
      this.log(c, id, x);
      finish(x);
    };
    const next = () =>
      links.length ? this.travel(c, links[0]!, done) : done("success");
    if (n.kind === "source") {
      next();
      return;
    }
    if (n.kind === "balance" || n.kind === "replicas") {
      const chosen = n.kind === "replicas" && c.write ? null : s.router!;
      const available =
        this.infra && n.kind === "balance"
          ? links.filter((e) => this.infra!.eligible(e.to))
          : chosen?.links;
      if (chosen && !available?.length) {
        this.mark(s, "noBackend");
        done("failure");
        return;
      }
      const edge = chosen
        ? chosen.take(c.key, this.random("route", id), available)
        : links.find((e) => e.port === "write")!;
      if (n.kind === "balance")
        this.infra?.routed(edge.to, available!.length < links.length);
      if (this.measured)
        s.routes.set(edge.to, (s.routes.get(edge.to) ?? 0) + 1);
      this.travel(c, edge, (x) => {
        chosen?.release(edge);
        done(x);
      });
      return;
    }
    if (n.kind === "app" || n.kind === "external" || n.kind === "sql") {
      if (this.infra?.unavailable(id)) {
        this.mark(s, "offline");
        done("failure");
        return;
      }
      this.serve(
        s,
        c,
        n.waiting,
        n.kind === "sql" && c.write ? n.write : n.service,
        n.kind === "external" ? n.failure : 0,
        (x) => (x === "success" ? next() : done(x)),
      );
      return;
    }

    if (n.kind === "cache") {
      const epoch = s.epoch;
      if (this.infra?.unavailable(id)) {
        if (this.infra.fault(id)?.work === "fallback") {
          this.mark(s, "origins");
          this.mark(s, "bypass");
          this.travel(c, links[0]!, done);
        } else done("failure");
        return;
      }
      const { key } = c;
      const clear = (k: number) => {
        s.lru.delete(k);
        s.expiry.delete(k);
      };
      const purge = () => {
        for (const [k, t] of s.expiry) {
          if (t > this.now) break;
          clear(k);
          this.mark(s, "expired");
        }
      };
      purge();
      if (c.write) {
        this.travel(c, links[0]!, (x) => {
          if (x === "success") clear(key);
          done(x);
        });
        return;
      }
      if (s.lru.has(key)) {
        s.lru.delete(key);
        s.lru.add(key);
        this.mark(s, "hits");
        this.log(c, id, "hit");
        this.after(n.hit, () => done("success"));
        return;
      }
      this.mark(s, "misses");
      this.log(c, id, "miss");
      const ready = advanceTime(this.now, n.miss);
      const waiting = s.fills.get(key);
      if (waiting && n.coalesce) {
        waiting.push((x) =>
          this.after(Math.max(0, ready - this.now), () => done(x)),
        );
        this.mark(s, "shared");
        this.log(c, id, "coalesced");
        return;
      }
      const group: Finish[] = [];
      if (n.coalesce) s.fills.set(key, group);
      this.mark(s, "origins");
      this.after(n.miss, () =>
        this.travel(c, links[0]!, (x) => {
          if (x === "success" && s.epoch === epoch) {
            clear(key);
            purge();
            if (s.lru.size >= n.capacity) {
              clear(s.lru.values().next().value!);
              this.mark(s, "evictions");
            }
            s.lru.add(key);
            s.expiry.set(key, advanceTime(this.now, n.ttl));
            this.log(c, id, "fill");
          }
          if (s.fills.get(key) === group) s.fills.delete(key);
          done(x);
          for (const callback of group ?? []) callback(x);
        }),
      );
      return;
    }
    if (n.kind === "queue") {
      const worker = this.nodes.get(links[0]!.to)!,
        w = worker.n;
      if (w.kind !== "worker") throw Error("Worker required");
      const full =
        worker.gauge.active >= (this.infra?.capacity(worker) ?? w.slots) &&
        worker.gauge.fifo.size >= n.capacity;
      // Refusal needs no delivery. Reserve before acknowledging a publication.
      if (!full && !this.canDispatch()) return;
      this.inc("published");
      this.log(c, id, "publish");
      if (full) {
        this.inc("refused");
        this.mark(s, "full");
        done("rejected");
        return;
      }
      const at = this.now;
      this.inc("accepted");
      this.mark(s, "admitted");
      this.log(c, id, "accepted");
      const job = (i: number) => {
        this.inc("operations");
        const ctx = {
          ...c,
          op: this.all.operations,
          parent: c.op,
          expired: () => false,
        };
        this.mark(worker, "calls");
        this.log(ctx, w.id, i ? "redelivery" : "dispatch");
        this.serve(worker, ctx, n.capacity, w.service, w.failure, (x) => {
          this.inc("finished");
          this.mark(worker, x);
          if (x === "success") {
            this.inc("acked");
            this.inc("jobMs", this.now - at);
            this.mark(s, "acks");
            this.log(ctx, w.id, "ack");
          } else if (x === "failure" && i < n.retries) {
            if (!this.canDispatch()) {
              this.mark(s, "awaitingRetry");
              this.log(ctx, w.id, "awaiting retry");
              return;
            }
            this.inc("redelivered");
            job(i + 1);
          } else {
            this.inc("dead");
            this.mark(s, "dead");
            this.log(ctx, w.id, "dead letter");
          }
        });
      };
      job(0);
      done("success");
      return;
    }

    if (n.kind === "bucket") {
      s.tokens = Math.min(
        n.burst,
        s.tokens + ((this.now - s.last) * n.refill) / 1000,
      );
      s.last = this.now;
      if (s.tokens < n.cost) {
        this.mark(s, "full");
        done("rejected");
        return;
      }
      s.tokens -= n.cost;
      this.mark(s, "admitted");
      next();
      return;
    }
    if (n.kind === "breaker") {
      const transition = (state: string) => {
        s.epoch++;
        s.mode = state;
        s.probes = 0;
        s.passed = 0;
        s.streak = 0;
        this.log(c, id, state);
        this.infra?.log(this.now, id, "breaker " + state);
        this.mark(s, state + "Transitions");
        if (state === "open") {
          s.opened = this.now;
          this.after(n.cooldown, () => {
            s.openMs += Math.max(
              0,
              this.now - Math.max(s.opened, this.g.workload.warmup),
            );
            transition("half-open");
          });
        }
      };
      if (
        s.mode === "open" ||
        (s.mode === "half-open" && s.probes >= n.probes)
      ) {
        this.mark(s, "blocked");
        done("open");
        return;
      }
      const epoch = s.epoch,
        probe = s.mode === "half-open";
      if (probe) {
        s.probes++;
        this.mark(s, "probes");
      }
      this.mark(s, "forwarded");
      this.travel(c, links[0]!, (x) => {
        if (probe) this.mark(s, x === "success" ? "probePass" : "probeFail");
        if (epoch === s.epoch) {
          if (probe) {
            if (x !== "success") transition("open");
            else if (++s.passed === n.probes) transition("closed");
          } else if (x === "success") s.streak = 0;
          else if (++s.streak >= n.threshold) transition("open");
        }
        done(x);
      });
      return;
    }
    if (n.kind === "fan") {
      if (this.pending + links.length > this.g.limits.pending) {
        this.stop ??= "pending";
        return;
      }
      let left = links.length,
        joined = false,
        bad: Outcome = "success";
      for (const link of links) {
        this.inc("children");
        this.log(c, id, "fork " + link.to);
        this.travel(c, link, (x) => {
          this.inc("joined");
          left--;
          this.log(c, id, "child " + link.to + " " + x);
          if (x !== "success") bad = x;
          if (!joined && (!left || (n.join === "first" && x === "success"))) {
            joined = true;
            this.log(c, id, "join " + n.join);
            done(n.join === "first" && x === "success" ? "success" : bad);
          }
        });
      }
      return;
    }
    throw Error("Unsupported " + n.kind);
  }
  // Observation barriers are read-only and never insert scheduler events.
  observe(at: number) {
    if (
      !Number.isFinite(at) ||
      at < this.now ||
      at > this.g.workload.duration ||
      at > this.nextTime()
    )
      throw Error("Outside current state interval");
    const { counts: c, stock } = this.inspect();
    return {
      at,
      generated: c.roots,
      completed: c.success,
      rejected: c.rejected,
      timeouts: c.timedOut,
      retries: c.retries,
      jobs: stock.jobs,
      active: stock.operations,
      stations: Array.from(this.nodes.values(), (s) => ({
        id: s.n.id,
        busy: s.gauge.active,
        depth: s.gauge.fifo.size,
        util: s.gauge.report(at, Math.max(0, at - this.g.workload.warmup))
          .utilization,
        keys: [...s.expiry.values()].filter((t) => t > at).length,
        mode: s.n.kind === "breaker" ? s.mode : "",
      })),
    };
  }
  nextTime() {
    return Math.min(
      this.heap.peek()?.atMs ?? Infinity,
      this.infra?.next() ?? Infinity,
    );
  }
  batch(size = 1024, until = Infinity) {
    if (!Number.isInteger(size) || size < 1 || size > 100000)
      throw Error("Invalid batch");
    for (let k = 0; k < size && !this.stop; k++) {
      const time = this.nextTime();
      if (until < this.g.workload.duration && time >= until) break;
      if (time >= this.g.workload.duration) {
        if (!this.measured) this.initial = stock(this.all);
        this.now = this.g.workload.duration;
        this.infra?.advance(this.now, this.all);
        this.stop = "horizon";
        break;
      }
      if (this.processed >= this.g.limits.events) {
        this.stop = "events";
        break;
      }
      if (!this.measured && time >= this.g.workload.warmup)
        this.initial = stock(this.all);
      this.now = time;
      this.infra?.advance(time, this.all);
      this.processed++;
      if (this.infra && time === this.infra.next()) {
        this.infra.control(time);
        this.infra.record(this.all);
        continue;
      }
      const e = this.heap.pop()!;
      const fn = this.actions.get(e.requestId)!;
      this.actions.delete(e.requestId);
      fn();
      this.infra?.record(this.all);
    }
    return this.inspect();
  }
  inspect() {
    return {
      now: this.now,
      processed: this.processed,
      pending: this.pending,
      peak: this.infra ? this.peak : this.heap.peak,
      reason: this.stop,
      counts: { ...this.all },
      stock: stock(this.all),
    };
  }
  cancel() {
    this.stop ??= "cancelled";
  }
  run() {
    while (!this.stop) this.batch();
    return this.result();
  }
  result() {
    const elapsed = Math.max(0, this.now - this.g.workload.warmup),
      v = this.window;
    const rate = (n: number) => ratio(1000 * n, elapsed);
    const components = Array.from(this.nodes.values(), (s) => {
      const m = (k: string) => s.measures.get(k) ?? 0;
      return {
        breaker: s.mode,
        openMs:
          s.openMs +
          (s.mode === "open"
            ? Math.max(0, this.now - Math.max(this.g.workload.warmup, s.opened))
            : 0),
        cacheEntries: s.lru.size,
        liveKeys: [...s.expiry.values()].filter((t) => t > this.now).length,
        hitRatio: ratio(m("hits"), m("hits") + m("misses")),
        originPerMiss: ratio(m("origins"), m("misses")),
        id: s.n.id,
        kind: s.n.kind,
        ...s.gauge.report(this.now, elapsed),
        counts: Object.fromEntries(s.measures),
        routes: Object.fromEntries(s.routes),
        held: s.router?.outstanding() ?? {},
        meanWait: ratio(m("waitMs"), m("starts")),
        meanService: ratio(m("serviceMs"), m("served")),
        readRate: rate(m("reads")),
        writeRate: rate(m("writes")),
        rejectRate: rate(m("rejected")),
        localRefusalRate: rate(m("full")),
        admitRate: rate(m("admitted")),
      };
    });
    return {
      ...this.inspect(),
      version: this.infra ? "chaos-v1" : "distributed-v2.1",
      ...(this.infra
        ? { resilience: this.infra.report(this.now, this.stop === "horizon") }
        : {}),
      manifest: JSON.parse(JSON.stringify(this.g)) as Graph,
      initial: { ...this.initial },
      elapsed,
      window: { ...v },
      offered: rate(v.roots),
      throughput: rate(v.success),
      attemptThroughput: rate(v.settled),
      physical: rate(v.attempts),
      background: rate(v.acked),
      meanJobMs: ratio(v.jobMs, v.acked),
      amplification: ratio(v.attempts, v.roots),
      loss: ratio(
        v.failed + v.rejected + v.timedOut,
        v.failed + v.rejected + v.timedOut + v.success,
      ),
      retainedSamples: this.latency.size + this.timeout.size,
      latency: (v.success === this.latency.size
        ? this.latency
        : new Latencies()
      ).summary(),
      timeout: (v.timedOut === this.timeout.size
        ? this.timeout
        : new Latencies()
      ).summary(),
      components,
      trace: this.notes.map((x) => ({ ...x })),
      omitted: this.omitted,
    };
  }
}
export type DistributedResult = ReturnType<Distributed["result"]>;
