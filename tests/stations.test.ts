import { test, expect } from "vitest";
import { Simulation } from "../packages/simulation-engine/src/index.js";
import { fixture } from "./fixture.js";

test("fractional arrivals at full capacity never report utilization above one", () => {
  const m = fixture(70, 8, 3, 0);
  m.workload.ratePerSecond = 375;
  m.workload.warmupMs = 6;
  m.seed = 0;
  m.architecture.nodes[1] = {
    kind: "sql",
    id: "stage",
    connections: 3,
    service: { kind: "fixed", ms: 8 },
    queueCapacity: 0,
  };
  m.architecture.nodes.push({
    kind: "sql",
    id: "node1",
    connections: 1,
    service: { kind: "exponential", meanMs: 1 },
    queueCapacity: 0,
  });
  m.architecture.edges.push({
    kind: "request",
    from: "stage",
    to: "node1",
    delayMs: 0,
  });
  const s = new Simulation(m);
  while (!s.inspect().reason) {
    s.step();
    const u = s.result().components[0]!.utilization;
    if (u !== null) expect(u).toBeLessThanOrEqual(1);
  }
});

test("manual D/D/1 finite queue, competing transitions, right censoring", () => {
  const sim = new Simulation(fixture(), 6);
  const starts: number[][] = [],
    depth: number[][] = [];
  let last = 0;
  while (!sim.inspect().reason) {
    sim.step();
    for (const e of sim.observations())
      if (e.kind === "started") starts.push([e.atMs, e.requestId, e.waitMs]);
    const d = sim.result().components[0]!.depth;
    if (d !== last) {
      depth.push([sim.observations()[0]!.atMs, d]);
      last = d;
    }
  }
  expect(starts).toEqual([
    [0, 1, 0],
    [15, 2, 5],
    [30, 3, 10],
    [45, 4, 15],
  ]);
  expect(depth).toEqual([
    [10, 1],
    [15, 0],
    [20, 1],
    [30, 0],
    [30, 1],
    [45, 0],
    [50, 1],
  ]);
  const traces = sim.traces();
  expect(traces.map((t) => t.arrivalMs)).toEqual([0, 10, 20, 30, 40, 50]);
  expect(traces.map((t) => t.intervals.at(-1)?.endMs)).toEqual([
    15,
    30,
    45,
    null,
    40,
    null,
  ]);
  expect(traces.map((t) => t.latencyMs)).toEqual([15, 20, 25, null, 0, null]);
  expect(traces.map((t) => t.outcome)).toEqual([
    "completed",
    "completed",
    "completed",
    "inFlight",
    "dropped",
    "inFlight",
  ]);
  const result = sim.result();
  expect(result.nowMs).toBe(51);
  expect(result.global).toMatchObject({
    generated: 6,
    completed: 3,
    dropped: 1,
    inFlight: 2,
  });
  expect(result.observation).toMatchObject({
    dropRate: 0.25,
    errorRate: 0.25,
    meanWaitMs: 7.5,
    latency: { meanMs: 20, p50Ms: 20, p95Ms: 25 },
  });
  expect(result.components[0]).toMatchObject({
    utilization: 1,
    meanDepth: 31 / 51,
    maxDepth: 1,
    starts: 4,
    completions: 3,
  });
});
test("arrival scheduled before equal release, zero-delay delivery follows release", () => {
  const s = new Simulation(fixture(21, 10, 1, 0));
  const log: string[] = [];
  while (!s.inspect().reason) {
    s.step();
    for (const e of s.observations()) if (e.atMs === 10) log.push(e.kind);
  }
  expect(log).toEqual([
    "arrived",
    "routed",
    "served",
    "completed",
    "delivered",
    "started",
  ]);
  expect(s.result().global.dropped).toBe(0);
});
test("delivery inserted before simultaneous release wins the tie", () => {
  const s = new Simulation(fixture(26, 10, 1, 0, 15), 3);
  expect(s.run().global).toMatchObject({ dropped: 1, completed: 1 });
  expect(s.traces()[1]!.outcome).toBe("dropped");
});
test("service at horizon retained and arrival at horizon excluded", () => {
  const r = new Simulation(fixture(10, 10)).run();
  expect(r).toMatchObject({
    processed: 2,
    pending: 1,
    nowMs: 10,
    next: { atMs: 10 },
    global: { generated: 1, completed: 0, inFlight: 1 },
    observation: { throughput: 0, dropRate: null, latency: { meanMs: null } },
  });
});
test("warm-up boundary pre-stock and full latency", () => {
  const m = fixture(20, 10);
  m.workload.warmupMs = 10;
  const r = new Simulation(m).run();
  expect(r.observation).toMatchObject({
    initialInFlight: 1,
    finalInFlight: 1,
    completed: 1,
    generated: 1,
    throughput: 100,
    latency: { meanMs: 10 },
  });
  expect(r.components[0]!.utilization).toBe(1);
});
test("warm-up clips intervals even if no events occur in window", () => {
  const m = fixture(20, 40);
  m.workload.warmupMs = 15;
  const r = new Simulation(m).run();
  expect(r.components[0]).toMatchObject({
    meanDepth: 1,
    maxDepth: 1,
    utilization: 1,
    arrivals: 0,
    meanWaitMs: null,
  });
  expect(r.observation.initialInFlight).toBe(2);
});
test("app and SQL slots exclude transit and release independently", () => {
  const m = fixture(10, 2, 2, 0, 1);
  m.architecture.nodes.push({
    id: "sql",
    kind: "sql",
    connections: 1,
    service: { kind: "fixed", ms: 3 },
    queueCapacity: 0,
  });
  m.architecture.edges.push({
    from: "stage",
    to: "sql",
    kind: "request",
    delayMs: 2,
  });
  const s = new Simulation(m, 1);
  const r = s.run();
  expect(r.components.map((c) => c.utilization)).toEqual([0.1, 0.3]);
  expect(s.traces()[0]).toMatchObject({
    visits: ["source", "stage", "sql"],
    latencyMs: 8,
    intervals: [
      { startMs: 0, endMs: 1 },
      { startMs: 1, endMs: 3 },
      { startMs: 3, endMs: 5 },
      { startMs: 5, endMs: 8 },
    ],
  });
});
test("two workers reuse slots without overlap beyond capacity", () => {
  const s = new Simulation(fixture(41, 20, 2, 0), 5);
  expect(s.run().global).toMatchObject({
    completed: 3,
    dropped: 0,
    inFlight: 2,
  });
  expect(s.traces().map((t) => t.intervals[1]!.startMs)).toEqual([
    0, 10, 20, 30, 40,
  ]);
});
test("waiting room drains at a completion and FIFO order survives compaction", () => {
  const s = new Simulation(fixture(2000, 12, 1, 20), 256);
  const r = s.run();
  expect(r.components[0]!.maxDepth).toBe(20);
  const served = s.traces().filter((t) => t.outcome === "completed");
  expect(served.map((t) => t.intervals.at(-1)!.endMs)).toEqual(
    served.map((_, i) => 12 * (i + 1)),
  );
});
