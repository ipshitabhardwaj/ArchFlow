import { test, expect } from "vitest";
import { scenario, fixed } from "@archflow/contracts";
import { Distributed } from "../packages/simulation-engine/src/distributed.js";
test("all writes bypass read selection and finish only on primary", () => {
  const g = scenario(13);
  g.workload.writes = 1;
  g.workload.segments[0]!.rate = 1;
  const r = new Distributed(g).run();
  expect(r.components.find((c) => c.id === "route")?.routes).toEqual({
    primary: 5,
  });
  expect(r.components.find((c) => c.id === "primary")?.counts.writes).toBe(5);
  expect(r.counts.success).toBe(5);
});
test("cache observation excludes expired keys without consuming LRU state", () => {
  const g = scenario(3);
  g.workload.segments[0]!.rate = 1;
  Object.assign(g.nodes[1]!, { ttl: 10 });
  const d = new Distributed(g);
  d.batch(100, 20);
  expect(d.observe(20).stations[1]!.keys).toBe(1);
  expect(d.observe(24).stations[1]!.keys).toBe(0);
  expect(d.run()).toEqual(new Distributed(g).run());
});
test("observation barriers exclude tied arrivals and preserve a busy interval", () => {
  const g = scenario(0);
  g.workload.warmup = 1;
  const d = new Distributed(g);
  expect(d.observe(0).generated).toBe(0);
  expect(() => d.observe(1)).toThrow();
  d.batch(100, 2.5);
  const p = d.observe(2.5);
  expect(p.generated).toBe(1);
  expect(p.stations.find((c) => c.id === "api")).toMatchObject({
    busy: 1,
    depth: 0,
    util: 0.5,
  });
  expect(d.nextTime()).toBe(2.5);
  expect(d.run()).toEqual(new Distributed(g).run());
});
test("queue publication cannot acknowledge a job that never obtained a delivery operation", () => {
  const g = scenario(6);
  g.limits.operations = 2;
  const r = new Distributed(g).run();
  expect(r.reason).toBe("operations");
  expect(r.counts.success).toBe(0);
  expect(r.stock.jobs).toBe(0);
});
test("fan dispatch reserves all branch entries before ownership transfers", () => {
  const g = scenario(11);
  g.limits.pending = 2;
  const r = new Distributed(g).run();
  expect(r.reason).toBe("pending");
  expect(r.stock.children).toBe(0);
});
test("job retry at operation cap remains observable without claiming redelivery", () => {
  const g = scenario(6);
  g.workload.segments[0]!.rate = 1;
  g.limits.operations = 3;
  Object.assign(g.nodes[2]!, { failure: 1 });
  const r = new Distributed(g).run();
  expect(r.reason).toBe("operations");
  expect(r.counts.redelivered).toBe(0);
  expect(r.stock.jobs).toBe(1);
});
test("first success leaves another child in service until its independent release", () => {
  const g = scenario(11);
  g.workload.duration = 10;
  g.workload.segments[0]!.rate = 1;
  Object.assign(g.nodes[1]!, { join: "first" });
  const r = new Distributed(g).run();
  expect(r.counts.success).toBe(1);
  expect(r.stock).toMatchObject({ children: 1, operations: 1, roots: 0 });
  expect(r.components[3]!.active).toBe(1);
});
test("retry after timeout can duplicate asynchronous side effects", () => {
  const g = scenario(6);
  g.edges[0]!.delay = 10;
  g.workload.duration = 100;
  g.workload.segments[0]!.rate = 1;
  Object.assign(g.retry, { timeout: 5, retries: 1, base: 0 });
  const r = new Distributed(g).run();
  expect(r.counts).toMatchObject({
    roots: 1,
    timedOut: 1,
    attempts: 2,
    published: 2,
    success: 0,
  });
});
test("deadline wins exact tie and prevents pending retry", () => {
  const g = scenario(0);
  g.workload.duration = 60;
  g.workload.segments[0]!.rate = 1;
  Object.assign(g.retry, { deadline: 8, timeout: 8, retries: 2, base: 0 });
  const r = new Distributed(g).run();
  expect(r.counts).toMatchObject({
    attempts: 1,
    deadlines: 1,
    success: 0,
    timedOut: 1,
  });
});
test("pending, samples, operations and cancellation conserve complex work", () => {
  for (const i of [5, 6, 8, 10, 11, 12])
    for (const k of [
      "pending",
      "samples",
      "operations",
      "events",
      "live",
    ] as const)
      for (const n of [1, 3, 7, 12]) {
        const g = scenario(i);
        g.limits[k] = n;
        g.workload.duration = 250;
        g.workload.warmup = 10;
        const d = new Distributed(g),
          r = d.run(),
          a = r.counts,
          v = r.window;
        expect(a.published).toBe(a.accepted + a.refused);
        expect(a.attempts).toBeLessThanOrEqual(a.roots * (g.retry.retries + 1));
        expect(r.pending).toBeLessThanOrEqual(g.limits.pending);
        expect(Math.min(...Object.values(r.stock))).toBeGreaterThanOrEqual(0);
        if (r.now >= 10) {
          expect(r.initial.jobs + v.accepted - v.dead - v.acked).toBe(
            r.stock.jobs,
          );
          expect(r.initial.attempts + v.attempts - v.settled).toBe(
            r.stock.attempts,
          );
          expect(r.initial.children + v.children - v.joined).toBe(
            r.stock.children,
          );
          expect(r.initial.operations + v.operations - v.finished).toBe(
            r.stock.operations,
          );
          expect(
            r.initial.roots +
              v.roots -
              v.success -
              v.failed -
              v.rejected -
              v.timedOut,
          ).toBe(r.stock.roots);
        }
        d.cancel();
        expect(d.result()).toEqual(r);
        const x = new Distributed(g);
        x.batch(1);
        x.cancel();
        const before = x.inspect();
        expect(x.batch()).toEqual(before);
      }
}, 60000);
test("expired coalesced leader propagates failure and does not cache it", () => {
  const g = scenario(5);
  g.nodes[2] = {
    kind: "external",
    id: "store",
    failure: 1,
    slots: 2,
    waiting: 10,
    service: fixed(10),
  };
  g.retry.timeout = 5;
  const r = new Distributed(g).run();
  expect(r.counts.timedOut).toBe(100);
  expect(r.components[1]!.liveKeys).toBe(0);
  expect(r.stock.operations).toBe(0);
});
test("breaker accepts limited probes after cooldown with simultaneous traffic", () => {
  const g = scenario(10);
  const seg = g.workload.segments[0]!;
  Object.assign(seg, { kind: "burst", count: 1 });
  g.workload.segments.push({ ...seg, at: 210, count: 10 });
  Object.assign(g.nodes[1]!, { threshold: 1, probes: 2 });
  const r = new Distributed(g).run();
  expect(r.components[1]!.counts).toMatchObject({
    blocked: 8,
    probes: 2,
    probeFail: 2,
  });
});
test("every routing policy releases reservations after downstream rejection", () => {
  for (const policy of [
    "hash",
    "leastActive",
    "random",
    "weighted",
    "roundRobin",
  ]) {
    const g = scenario(1);
    Object.assign(g.nodes[1]!, { policy });
    g.workload.segments[0]!.kind = "burst";
    const d = new Distributed(g);
    expect(() => d.batch(0)).toThrow();
    const r = d.run();
    expect(Object.values(r.components[1]!.held).every((v) => v === 0)).toBe(
      true,
    );
    expect(r.counts.rejected).toBeGreaterThan(0);
  }
});
test("cancellation freezes work and fresh replay clears timers", () => {
  const g = scenario(8),
    d = new Distributed(g);
  d.batch(180);
  d.cancel();
  const stopped = d.result();
  expect(stopped.reason).toBe("cancelled");
  expect(stopped.stock.operations).toBeGreaterThan(0);
  expect(d.run()).toEqual(stopped);
  expect(new Distributed(g).inspect().processed).toBe(0);
});
