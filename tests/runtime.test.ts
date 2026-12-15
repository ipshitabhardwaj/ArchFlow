import { test, expect } from "vitest";
import {
  Simulation,
  canonical,
} from "../packages/simulation-engine/src/index.js";
import { fixture } from "./fixture.js";
import { createHash } from "node:crypto";
test.each(["maxSamples", "maxEvents", "maxInFlight", "maxPending"] as const)(
  "atomic %s limit",
  (limit) => {
    const m = fixture(51, 15);
    m.limits[limit] = limit === "maxEvents" ? 6 : 1;
    const s = new Simulation(m, 6);
    const r = s.run();
    expect(r).toMatchObject({
      complete: false,
      state: "limited",
      reason: limit,
    });
    expect(r.pending).toBeGreaterThan(0);
    expect(r.global.generated).toBe(
      r.global.completed + r.global.inFlight + r.global.dropped,
    );
    if (limit === "maxPending") expect(r.processed).toBe(0);
    if (limit === "maxEvents") expect(r.processed).toBe(6);
    if (limit === "maxInFlight") expect(r.global.inFlight).toBe(1);
    if (limit === "maxSamples") expect(r.global.completed).toBe(1);
    s.resume();
    s.step();
    expect(s.result()).toEqual(r);
  },
);
test("completion that would start a waiter and route downstream reserves both entries", () => {
  const m = fixture(19, 15);
  m.architecture.nodes.push({
    kind: "sql",
    id: "db",
    service: { kind: "fixed", ms: 1 },
    queueCapacity: 1,
    connections: 1,
  });
  m.architecture.edges.push({
    kind: "request",
    from: "stage",
    to: "db",
    delayMs: 0,
  });
  m.limits.maxPending = 2;
  // A second arrival is the final one. Its delivery becomes a waiter.
  const s = new Simulation(m);
  expect(s.run().reason).toBe("horizon");
  expect(s.inspect().peakPending).toBe(2);
});
test("pause, cooperative cancel, terminal immobility, reset", () => {
  const s = new Simulation(fixture(), 1);
  expect(s.state).toBe("ready");
  s.batch(4);
  s.pause();
  const before = s.inspect();
  expect(s.run().state).toBe("paused");
  expect(s.step()).toEqual(before);
  s.resume();
  expect(s.step().processed).toBe(5);
  s.cancel();
  const stop = s.run();
  expect(stop).toMatchObject({
    complete: false,
    state: "cancelled",
    reason: "cancelled",
    global: { cancelled: 0, inFlight: 1 },
  });
  s.pause();
  s.resume();
  expect(s.run()).toEqual(stop);
  s.reset();
  expect(s.traces()).toEqual([]);
  expect(s.run()).toEqual(new Simulation(fixture()).run());
  s.reset();
  expect(s.inspect().nowMs).toBe(0);
});
test("empty exposure and cancellation before first pop", () => {
  const s = new Simulation(fixture());
  s.cancel();
  expect(s.result().observation).toMatchObject({
    throughput: null,
    meanServiceMs: null,
    dropRate: null,
  });
  expect(s.result().components[0]!.utilization).toBeNull();
});
test("reject invalid commands, unsupported service and invalid trace budgets", () => {
  for (const n of [-1, 257, NaN, 0.2])
    expect(() => new Simulation(fixture(), n)).toThrow();
  for (const n of [-1, 0, NaN, Infinity, 0.2])
    expect(() => new Simulation(fixture()).batch(n)).toThrow();
  expect(() => new Simulation(fixture(10, 0))).toThrow();
  const m = fixture();
  m.workload.ratePerSecond = 0;
  expect(() => new Simulation(m)).toThrow();
});
test("positive delay rounded to zero terminates with previous state intact", () => {
  const m = fixture(25, 1, 1, 0, 1e-25);
  const r = new Simulation(m).run();
  expect(r).toMatchObject({
    reason: "invalidState",
    state: "invalid",
    complete: false,
    global: { generated: 1, completed: 1 },
    next: { atMs: 10 },
  });
  expect(r.error).toMatch(/unrepresentable/);
});
test("low Poisson traffic may be empty, high rate fixed traffic remains incremental", () => {
  const m = fixture(1, 0.001);
  m.workload.arrivals = "poisson";
  m.workload.ratePerSecond = 0.001;
  expect(new Simulation(m).run()).toMatchObject({
    processed: 0,
    pending: 0,
    complete: true,
    nowMs: 1,
  });
  m.workload.arrivals = "constant";
  m.workload.ratePerSecond = 100000;
  expect(new Simulation(m).run()).toMatchObject({
    processed: 300,
    peakPending: 2,
    global: { generated: 100, completed: 100 },
  });
});
test("canonical hash excludes traces, repeated runs and resets match, independent of service streams", () => {
  const m = fixture(10000);
  m.workload.arrivals = "poisson";
  const s = new Simulation(m, 20);
  const hash = (sim: Simulation) =>
    createHash("sha256").update(canonical(sim.run())).digest("hex");
  const h = hash(s);
  expect(hash(new Simulation(m))).toBe(h);
  s.reset();
  s.batch(31);
  expect(hash(s)).toBe(h);
  const timestamps = s.traces().map((t) => t.arrivalMs);
  expect(timestamps).toHaveLength(20);
  const n = m.architecture.nodes[1]!;
  if (n.kind !== "app") throw Error();
  n.service = { kind: "exponential", meanMs: 50 };
  const other = new Simulation(m, 20);
  other.run();
  expect(other.traces().map((t) => t.arrivalMs)).toEqual(timestamps);
  m.seed++;
  const changed = new Simulation(m, 20);
  expect(hash(changed)).not.toBe(hash(other));
  expect(changed.traces().map((t) => t.arrivalMs)).not.toEqual(timestamps);
});
test("Poisson arrivals over 1000 one-second bins exhibit expected rate and count variance", () => {
  const m = fixture(1000000, 1);
  m.workload.arrivals = "poisson";
  m.workload.ratePerSecond = 12;
  const bins = new Uint32Array(1000);
  const s = new Simulation(m);
  while (!s.inspect().reason) {
    s.step();
    for (const e of s.observations())
      if (e.kind === "arrived") bins[Math.floor(e.atMs / 1000)]!++;
  }
  const mean = s.result().global.generated / 1000;
  const variance = bins.reduce((sum, k) => sum + (k - mean) ** 2, 0) / 999;
  expect(Math.abs(mean - 12)).toBeLessThan(0.5);
  expect(Math.abs(variance - 12)).toBeLessThan(2);
});
