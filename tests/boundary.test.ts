import { expect, test } from "vitest";
import { Simulation } from "../packages/simulation-engine/src/index.js";
import { fixture } from "./fixture.js";
test("last eligible completion at the exact event budget gives horizon precedence", () => {
  const m = fixture(10, 5);
  m.limits.maxEvents = 3;
  expect(new Simulation(m).run()).toMatchObject({
    complete: true,
    nowMs: 10,
    pending: 0,
    processed: 3,
  });
});
test("simultaneous releases across nodes keep insertion sequence, zero-delay routing and ordinal", () => {
  const m = fixture(21, 5);
  m.architecture.nodes.push({
    kind: "sql",
    id: "db",
    connections: 1,
    service: { kind: "fixed", ms: 10 },
    queueCapacity: 0,
  });
  m.architecture.edges.push({
    from: "stage",
    to: "db",
    kind: "request",
    delayMs: 0,
  });
  const s = new Simulation(m);
  const log = [];
  while (!s.inspect().reason) {
    s.step();
    for (const e of s.observations())
      if (e.atMs === 15) log.push([e.nodeId, e.kind, e.ordinal]);
  }
  expect(log).toEqual([
    ["db", "served", 0],
    ["db", "completed", 1],
    ["stage", "served", 0],
    ["stage", "routed", 1],
    ["db", "delivered", 0],
    ["db", "started", 1],
  ]);
});
test("network at horizon remains transit and consumes no local busy time", () => {
  const s = new Simulation(fixture(10, 1, 1, 0, 10), 1);
  const r = s.run();
  expect(r).toMatchObject({
    transit: 1,
    global: { generated: 1, inFlight: 1 },
    pending: 1,
  });
  expect(r.components[0]).toMatchObject({
    active: 0,
    arrivals: 0,
    utilization: 0,
  });
  expect(s.traces()[0]!.intervals[0]!.endMs).toBeNull();
});
test("caller inspection cannot rewrite heap, observations or traces", () => {
  const s = new Simulation(fixture(), 1);
  const step = s.step();
  const history = s.traces();
  history[0]!.visits.length = 0;
  const next = step.next!;
  next.atMs = 5000;
  s.observations().pop();
  expect(s.observations()).toHaveLength(2);
  expect(s.traces()[0]!.visits).toEqual(["source"]);
  expect(s.run()).toEqual(new Simulation(fixture()).run());
});
test("stopping before warm-up leaves no fabricated measurements", () => {
  const m = fixture();
  m.workload.warmupMs = 40;
  m.limits.maxEvents = 6;
  const r = new Simulation(m).run();
  expect(r.reason).toBe("maxEvents");
  expect(r.observation).toMatchObject({
    elapsedMs: 0,
    initialInFlight: 0,
    finalInFlight: 0,
    offeredPerSecond: null,
  });
  expect(r.components[0]).toMatchObject({
    maxDepth: null,
    meanDepth: null,
    utilization: null,
  });
});
