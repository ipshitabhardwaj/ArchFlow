import { test, expect } from "vitest";
test("a sample stop never displays a partial percentile as complete", () => {
  const g = scenario(0);
  g.limits.samples = 1;
  const r = new Distributed(g).run();
  expect(r.reason).toBe("samples");
  expect(r.retainedSamples).toBe(1);
  expect(r.latency.meanMs).toBeNull();
});
test("racing fan success ignores late failures while all waits for failure", () => {
  const g = scenario(11);
  g.workload.duration = 100;
  g.workload.segments[0]!.rate = 1;
  g.nodes[3] = {
    kind: "external",
    id: "right",
    slots: 1,
    waiting: 0,
    failure: 1,
    service: fixed(20),
  };
  expect(new Distributed(g).run().counts.failed).toBe(1);
  Object.assign(g.nodes[1]!, { join: "first" });
  const r = new Distributed(g).run();
  expect(r.counts).toMatchObject({ success: 1, failed: 0, joined: 2 });
});
import { Distributed } from "../packages/simulation-engine/src/distributed.js";
import { scenario, fixed, parseGraph } from "@archflow/contracts";
test("virtual bucket refills exactly at one token", () => {
  const g = scenario(9);
  Object.assign(g.workload.segments[0]!, { kind: "constant", rate: 2 });
  Object.assign(g.nodes[1]!, { burst: 1, refill: 1 });
  const r = new Distributed(g).run();
  expect(r.counts.rejected).toBe(5);
});
test("v2 limits, cancellation and warm-up balances", () => {
  for (const k of [
    "events",
    "samples",
    "operations",
    "pending",
    "live",
  ] as const) {
    const g = scenario(11);
    g.limits[k] = 1;
    const r = new Distributed(g).run();
    expect(r.reason).toBe(k);
    expect(Math.min(...Object.values(r.stock))).toBeGreaterThanOrEqual(0);
  }
  const g = scenario(12);
  g.workload.warmup = 1500;
  const d = new Distributed(g);
  d.batch(12000);
  d.cancel();
  const r = d.result(),
    v = r.window;
  expect(d.batch(100)).toEqual(d.inspect());
  expect(r.reason).toBe("cancelled");
  expect(r.initial.jobs + v.accepted).toBe(v.acked + v.dead + r.stock.jobs);
  expect(r.initial.roots + v.roots).toBe(
    v.success + v.rejected + v.failed + v.timedOut + r.stock.roots,
  );
  expect(r.initial.operations + v.operations).toBe(
    v.finished + r.stock.operations,
  );
  expect(r).toEqual(d.result());
});
test("reject unsupported configurations and preserve class and key streams", () => {
  const bad = scenario(6);
  bad.edges[1]!.delay = 1;
  expect(() => parseGraph(bad)).toThrow();
  const s = scenario(3);
  s.workload.segments[0]!.kind = "poisson";
  s.workload.writes = 0.25;
  const arrivals = () =>
    new Distributed(s)
      .run()
      .trace.filter(
        (e) => e.node === "web" && ["read", "write"].includes(e.event),
      )
      .slice(0, 25);
  const before = arrivals();
  s.seed++;
  expect(arrivals()).not.toEqual(before);
  s.seed--;
  Object.assign(s.nodes[2]!, { service: { kind: "exponential", meanMs: 5 } });
  expect(arrivals()).toEqual(before);
});
test("timeouts continue consuming service, retry stops on logical success", () => {
  const g = scenario(0);
  Object.assign(g.nodes[1]!, { slots: 1, service: fixed(10) });
  Object.assign(g.retry, { timeout: 10, retries: 2, base: 1 });
  g.workload.duration = 50;
  g.workload.segments[0]!.rate = 1;
  const r = new Distributed(g).run();
  expect(r.counts).toMatchObject({
    timedOut: 1,
    retries: 2,
    attempts: 3,
    wastedMs: 30,
    success: 0,
  });
  g.retry.timeout = 11;
  expect(new Distributed(g).run().counts).toMatchObject({
    attempts: 1,
    success: 1,
    retries: 0,
  });
});
test("half-open recovers after successful probe and failures can recover on retry", () => {
  const g = scenario(10);
  Object.assign(g.nodes[2]!, { failure: 0.5 });
  Object.assign(g.nodes[1]!, { threshold: 1, cooldown: 20 });
  g.retry.retries = 1;
  const r = new Distributed(g).run();
  expect(r.components[1]!.counts.closedTransitions).toBeGreaterThan(0);
  expect(r.counts.recovered).toBeGreaterThan(0);
});
test("cold cache fills once, hits update LRU, zero processing and boundary expiration", () => {
  const g = scenario(5);
  g.workload.segments[0]!.count = 50;
  const r = new Distributed(g).run();
  expect(r.components[1]!.counts.origins).toBe(1);
  expect(r.counts.success).toBe(50);
  const a = scenario(3);
  a.workload.duration = 31;
  a.workload.keys = 1;
  a.workload.segments[0]!.rate = 100;
  Object.assign(a.nodes[1]!, { ttl: 10, miss: 0 });
  Object.assign(a.nodes[2]!, { service: fixed(0) });
  expect(new Distributed(a).run().components[1]!.counts.expired).toBe(3);
});
test("parallel maximum, per child conservation and exact FIFO", () => {
  const g = scenario(11);
  g.workload.segments[0]!.rate = 1;
  const r = new Distributed(g).run();
  expect(r.latency.meanMs).toBe(14);
  expect(r.counts.joined).toBe(10);
  const m = scenario(6);
  m.limits.traces = 3000;
  m.workload.segments[0]!.kind = "burst";
  Object.assign(m.nodes[2]!, { failure: 0 });
  const a = new Distributed(m).run();
  expect(a.counts).toMatchObject({ acked: 42, accepted: 42, refused: 58 });
  expect(a.omitted).toBe(0);
  expect(a.trace.filter((e) => e.event === "ack").map((e) => e.root)).toEqual(
    Array.from({ length: 42 }, (_, i) => i + 1),
  );
});
test("integrated ramp, burst and piecewise rates", () => {
  const g = scenario(0),
    w = g.workload;
  const s = w.segments[0]!;
  Object.assign(s, { kind: "ramp", rate: 10, end: 20 });
  w.duration = 3000;
  w.segments.push(
    { ...s, at: 1000, kind: "burst", count: 11 },
    { ...s, at: 2000, rate: 20, end: 10 },
  );
  expect(new Distributed(g).run().counts.roots).toBe(41);
});
