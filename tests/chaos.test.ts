import { expect, test } from "vitest";
import {
  scenario,
  parseChaos,
  type Chaos,
  type Fault,
} from "@archflow/contracts";
export const fault = (target: string, over: Partial<Fault> = {}): Fault => ({
  id: "incident",
  target,
  start: 10,
  duration: 20,
  restart: 0,
  kind: "outage",
  work: "finish",
  value: 1,
  ...over,
});
export const plan = (...faults: Fault[]): Chaos => ({
  version: 1,
  faults,
  health: null,
  scale: null,
  recovery: { bin: 50, sustain: 2, success: 0.9, throughput: 1 },
});
test("reject malformed and ambiguous incidents without editing inputs", () => {
  const g = scenario(0),
    a = fault("api");
  for (const f of [
    { start: -1 },
    { duration: 0 },
    { target: "web" },
    { target: "unknown" },
    { kind: "loss" },
    { work: "interrupt" },
    { value: NaN },
    { restart: -1 },
    { duration: Infinity },
    { policy: "ignore" },
  ])
    expect(() => parseChaos(g, plan({ ...a, ...f } as Fault))).toThrow();
  expect(() => parseChaos(g, plan(a, a))).toThrow();
  expect(() =>
    parseChaos(g, plan({ ...a, restart: 1 }, { ...a, start: 30, id: "other" })),
  ).toThrow();
  const p = plan({ ...a, start: 30, id: "other" }, a);
  expect(parseChaos(g, p).faults[0]!.id).toBe("incident");
  expect(p.faults[0]!.id).toBe("other");
  expect(() => parseChaos(g, { ...p, version: 2 })).toThrow();
});
import { Distributed } from "../packages/simulation-engine/src/distributed.js";
function small(i = 0) {
  const g = scenario(i);
  g.workload.duration = 60;
  g.workload.segments[0]!.rate = 100;
  return g;
}
test("outage wins arrival, existing service finishes, restart delays admission", () => {
  const g = small();
  const d = new Distributed(
    g,
    plan(fault("api", { start: 8, duration: 17, restart: 5 })),
  );
  const r = d.run();
  expect(r.counts).toMatchObject({ success: 4, failed: 2 });
  expect(r.resilience!.transitions.map((e) => e.at)).toEqual([8, 25, 30]);
  expect(r.trace.find((e) => e.event === "logical success")!.at).toBe(8);
  expect(new Distributed(g).run().counts.success).toBe(6);
});
test("in transit delivery survives disconnection and later delay is captured at dispatch", () => {
  const g = small();
  g.edges[0]!.delay = 6;
  const f = fault("web:next:api", {
    start: 5,
    duration: 10,
    kind: "disconnect",
    work: "dispatch",
  });
  const r = new Distributed(
    g,
    plan(f, { ...f, id: "lag", kind: "delay", value: 5, start: 15 }),
  ).run();
  expect(
    r.trace.filter((e) => e.event.startsWith("logical ")).map((e) => e.at),
  ).toEqual([14, 16, 39, 44, 54]);
  expect(r.counts.failed).toBe(1);
});
test("active worker interruption releases once, retries queue until recovery", () => {
  const g = small(6);
  g.workload.duration = 100;
  g.workload.segments[0]!.rate = 1;
  Object.assign(g.nodes[2]!, { failure: 0 });
  const r = new Distributed(
    g,
    plan(fault("send", { work: "interrupt" })),
  ).run();
  expect(r.counts).toMatchObject({
    redelivered: 1,
    accepted: 1,
    acked: 1,
    dead: 0,
    jobMs: 55,
  });
  expect(r.stock.jobs).toBe(0);
  expect(r.components[2]!.counts.interrupted).toBe(1);
});
test("capacity below busy slots grandfathers both connections", () => {
  const g = small(2);
  g.workload.segments[0]!.rate = 200;
  const r = new Distributed(
    g,
    plan(fault("store", { kind: "capacity", start: 6, duration: 14 })),
  ).run();
  expect(
    r.trace
      .filter((e) => e.event === "start")
      .slice(0, 4)
      .map((e) => e.at),
  ).toEqual([0, 5, 17, 20]);
});
test("cache flush keeps old coalesced waiters and suppresses old fill", () => {
  const g = small(5);
  g.workload.segments[0]!.count = 5;
  const r = new Distributed(
    g,
    plan(fault("items", { kind: "flush", work: "cold" })),
  ).run();
  expect(r.counts.success).toBe(5);
  expect(r.components[1]!.cacheEntries).toBe(0);
});
test("breaker opens on outage and probes restored dependency", () => {
  const g = small(10);
  g.workload.duration = 80;
  Object.assign(g.nodes[1]!, { threshold: 1, cooldown: 20 });
  Object.assign(g.nodes[2]!, { failure: 0 });
  const r = new Distributed(g, plan(fault("partner", { start: 0 }))).run();
  expect(
    r
      .resilience!.transitions.filter((e) => e.target === "guard")
      .map((e) => [e.event, e.at]),
  ).toEqual([
    ["breaker open", 0],
    ["breaker half-open", 20],
    ["breaker closed", 28],
  ]);
});
test("recovery at timeout preserves timeout ownership and no further retry after deadline", () => {
  const g = small();
  g.workload.segments[0]!.rate = 1;
  Object.assign(g.retry, { timeout: 8, deadline: 8, retries: 2 });
  const r = new Distributed(
    g,
    plan(fault("api", { start: 1, duration: 7 })),
  ).run();
  expect(r.counts).toMatchObject({
    timedOut: 1,
    retries: 0,
    success: 0,
    returned: 1,
  });
});
test("health exclusion after two probes, delayed re-entry and no eligible backend", () => {
  const g = small(1);
  g.workload.duration = 90;
  const p = plan(fault("east", { duration: 40 }));
  p.health = { interval: 10, failures: 2, passes: 2 };
  const r = new Distributed(g, p).run();
  expect(r.resilience!.transitions.map((e) => e.at)).toEqual([10, 20, 50, 60]);
  expect(r.resilience!.diverted).toBe(4);
  p.faults.push(fault("west", { id: "both", duration: 40 }));
  expect(new Distributed(g, p).run().components[1]!.counts.noBackend).toBe(4);
});
test("scale decision waits for startup and cooldown, drain lowers admissions immediately", () => {
  const g = small();
  Object.assign(g.workload.segments[0]!, { kind: "burst", count: 5 });
  const p = plan();
  p.scale = {
    target: "api",
    min: 1,
    max: 2,
    step: 1,
    interval: 5,
    up: 2,
    down: 0,
    cooldown: 20,
    startup: 5,
    drain: 5,
    unitCost: 2,
  };
  const r = new Distributed(g, p).run();
  expect(r.resilience!.transitions.map((e) => [e.at, e.event])).toEqual([
    [5, "starting"],
    [10, "started"],
    [25, "draining"],
    [30, "removed"],
  ]);
  expect(r.resilience!.instanceMs).toBe(85);
  expect(r.trace.filter((e) => e.event === "start").map((e) => e.at)).toEqual([
    0, 0, 8, 8, 10,
  ]);
});
test("recovery needs two whole bins, not a single favorable exit", () => {
  const g = small(),
    p = plan(fault("api"));
  p.recovery.bin = 10;
  const r = new Distributed(g, p).run();
  expect(r.resilience).toMatchObject({
    onset: 10,
    restoration: 30,
    recovered: 50,
    recoveryMs: 20,
    violationMs: 20,
    availability: 4 / 6,
  });
  g.workload.duration = 49;
  expect(new Distributed(g, p).run().resilience!.recovered).toBeNull();
});
test("pending cap during recovery keeps undispatched worker job waiting", () => {
  const g = small(6);
  g.limits.pending = 3;
  Object.assign(g.nodes[2]!, { slots: 3 });
  const r = new Distributed(
    g,
    plan(fault("send", { start: 0, duration: 25 })),
  ).run();
  expect(r.reason).toBe("pending");
  expect(r.now).toBe(25);
  expect(r.components[2]).toMatchObject({ active: 2, queued: 1 });
  expect(r.stock.jobs).toBe(3);
});
test("faulted fan and asynchronous work conserve every stock at each control and data step", () => {
  for (const key of [
    "pending",
    "events",
    "samples",
    "live",
    "operations",
  ] as const)
    for (const cap of [1, 3, 8, 60, 500]) {
      const g = small(12);
      g.limits[key] = cap;
      g.workload.duration = 180;
      g.workload.warmup = 20;
      g.workload.segments[0]!.rate = 500;
      const p = plan(
        fault("send", { work: "interrupt", start: 40 }),
        fault("store", { id: "s", start: 10 }),
        fault("items", { id: "c", work: "fallback", start: 25 }),
      );
      p.scale = {
        target: "send",
        min: 1,
        max: 3,
        step: 1,
        interval: 10,
        cooldown: 15,
        startup: 5,
        drain: 10,
        up: 1,
        down: 0,
        unitCost: 1,
      };
      const d = new Distributed(g, p);
      do {
        const { counts: c, stock: v, pending } = d.batch(1);
        expect(pending).toBeLessThanOrEqual(g.limits.pending);
        expect(c.operations).toBeLessThanOrEqual(g.limits.operations);
        expect(c.roots).toBe(
          v.roots + c.success + c.rejected + c.failed + c.timedOut,
        );
        expect(c.published).toBe(c.accepted + c.refused);
        expect(c.attempts).toBe(c.settled + v.attempts);
        expect(c.children).toBe(c.joined + v.children);
        expect(c.operations).toBe(c.finished + v.operations);
        expect(c.accepted).toBe(c.acked + c.dead + v.jobs);
        expect(Math.min(...Object.values(v))).toBeGreaterThanOrEqual(0);
      } while (!d.inspect().reason);
      const r = d.result();
      if (r.now >= 20) {
        expect(
          r.initial.jobs + r.window.accepted - r.window.acked - r.window.dead,
        ).toBe(r.stock.jobs);
        expect(
          r.initial.roots +
            r.window.roots -
            r.window.success -
            r.window.failed -
            r.window.timedOut -
            r.window.rejected,
        ).toBe(r.stock.roots);
      }
    }
}, 30000);
test("cancellation freezes a compound run and fresh replay is deterministic", () => {
  const g = small(12),
    p = plan(
      fault("send", { start: 1, work: "interrupt" }),
      fault("items", { id: "cold", work: "fallback", start: 2 }),
    );
  const d = new Distributed(g, p);
  d.batch(12);
  d.cancel();
  const stopped = d.result();
  expect(stopped.reason).toBe("cancelled");
  expect(d.run()).toEqual(stopped);
  expect(new Distributed(g, p).run()).toEqual(new Distributed(g, p).run());
});
test("fault probability endpoints, repeated recovery and cache fallback", () => {
  const g = small(7);
  g.retry.timeout = 0;
  const a = fault("partner", {
    kind: "errors",
    value: 1,
    start: 0,
    duration: 15,
  });
  const r = new Distributed(
    g,
    plan(a, { ...a, id: "second", start: 30 }),
  ).run();
  expect(r.counts.failed).toBe(3);
  const m = small(3);
  const f = fault("items", { work: "fallback", start: 0, duration: 60 });
  const b = new Distributed(m, plan(f)).run();
  expect(b.components[1]!.counts.bypass).toBe(6);
  expect(b.components[2]!.counts.calls).toBe(6);
  expect(
    new Distributed(m, plan({ ...f, work: "cold" })).run().counts.failed,
  ).toBe(6);
});
test("detect actual failed routes and keep load isolated from lossy dispatch", () => {
  const g = small(1);
  const a = plan(fault("east", { start: 0, duration: 40 }));
  a.health = { interval: 10, failures: 2, passes: 1 };
  const r = new Distributed(g, a).run();
  expect(r.resilience!.exposed).toBe(1);
  expect(
    r.resilience!.transitions.find((e) => e.event === "excluded")?.detail,
  ).toBe(20);
  const f = fault("web:next:router", {
    kind: "loss",
    work: "dispatch",
    value: 1,
    start: 0,
    duration: 60,
  });
  const d = new Distributed(g, plan(f)).run();
  expect(d.counts.failed).toBe(6);
  expect(d.counts.roots).toBe(r.counts.roots);
  expect(d.components[1]!.counts.calls).toBeUndefined();
});
test("detached live report cannot rewrite pending fault targets or closed evidence", () => {
  const p = plan(fault("api"));
  p.recovery.bin = 5;
  const d = new Distributed(small(), p);
  d.batch(3);
  const copy = d.result().resilience!;
  copy.plan.faults[0]!.target = "other";
  copy.bins[0]!.pass = true;
  expect(d.run()).toEqual(new Distributed(small(), p).run());
});
test("mixed exit failures distinguish degradation from complete loss and unknown gaps", () => {
  const p = plan(fault("api", { start: 10, duration: 30 }));
  p.recovery.bin = 20;
  const r = new Distributed(small(), p).run().resilience!;
  expect(r).toMatchObject({
    degradedMs: 0,
    noSuccessBreachMs: 30,
    violationMs: 30,
  });
  // The 10 ms arrival now completes at 22 during the first outage bin.
  const mixed = small();
  mixed.workload.duration = 80;
  Object.assign(mixed.nodes[1]!, { service: { kind: "fixed", ms: 12 } });
  const other = plan(fault("api", { start: 20, duration: 40 }));
  other.recovery.bin = 20;
  expect(new Distributed(mixed, other).run().resilience).toMatchObject({
    degradedMs: 20,
    noSuccessBreachMs: 20,
    violationMs: 40,
  });
  const g = small();
  g.workload.segments[0]!.rate = 1;
  p.recovery.throughput = 0;
  expect(new Distributed(g, p).run().resilience).toMatchObject({
    availability: null,
    unknownMs: 50,
  });
});
test("fault at startup, budgets during scaling, seeded loss and sparse policies", () => {
  const g = small();
  Object.assign(g.workload.segments[0]!, { kind: "burst", count: 9 });
  const p = plan(fault("api", { start: 10, duration: 20 }));
  p.scale = {
    target: "api",
    min: 1,
    max: 2,
    step: 1,
    interval: 5,
    up: 2,
    down: 0,
    cooldown: 20,
    startup: 5,
    drain: 5,
    unitCost: 1,
  };
  const r = new Distributed(g, p).run();
  expect(
    r.trace.filter((e) => e.event === "start" && e.at >= 10 && e.at < 30),
  ).toHaveLength(0);
  expect(
    r.resilience!.transitions.filter((e) => e.at === 10).map((e) => e.event),
  ).toEqual(["fail incident outage", "started"]);
  for (const events of [21, 22, 23, 24]) {
    g.limits.events = events;
    const d = new Distributed(g, p).run();
    expect(d.processed).toBe(events);
    expect(d.reason).toBe("events");
    expect(d.components[1]!.active + d.components[1]!.queued).toBe(
      d.stock.roots,
    );
  }
  const invalid = { ...p, scale: { ...p.scale, max: 0 } };
  expect(() => new Distributed(g, invalid)).toThrow();
  expect(
    () =>
      new Distributed(g, {
        ...p,
        health: { interval: 5, passes: 1, failures: 1 },
      }),
  ).toThrow();
  expect(
    () => new Distributed(g, { ...p, scale: { ...p.scale, min: 3 } }),
  ).toThrow();
});
