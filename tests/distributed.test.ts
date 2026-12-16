import { test, expect } from "vitest";
import {
  scenario,
  cases,
  parseGraph,
  fixed,
  wire,
  component,
} from "@archflow/contracts";
import { Distributed } from "@archflow/simulation-engine";
test("A strict DAG, typed ports and frozen copy", () => {
  for (const i of cases.keys())
    expect(parseGraph(scenario(i))).toEqual(scenario(i));
  const g = scenario(0),
    d = new Distributed(g);
  g.nodes.push(component("app", "loop"));
  g.edges.push(wire("loop", "loop"), wire("api", "loop"));
  expect(() => parseGraph(g)).toThrow(/Cycle/);
  expect(d.batch(1).counts.roots).toBe(1);
  g.edges[0]!.input = "consume";
  expect(() => parseGraph(g)).toThrow(/input/);
});
test("B service slots and routing", () => {
  const g = scenario(1);
  g.workload.segments[0]!.kind = "burst";
  for (const n of g.nodes)
    if (n.kind === "app") {
      n.waiting = 1;
      n.service = fixed(5);
    }
  const r = new Distributed(g).run();
  expect(r.components[1]!.routes).toEqual({ east: 50, west: 50 });
  expect(r.counts.success).toBe(6);
  expect(r.stock.operations).toBe(0);
});
test("A invalid budget", () => {
  expect(() => parseGraph({ ...scenario(0), limits: {} })).toThrow();
});
test("C cold stampede, TTL equality and primary routing", () => {
  const a = new Distributed(scenario(4)).run(),
    b = new Distributed(scenario(5)).run();
  expect([
    a.components[1]!.counts.origins,
    b.components[1]!.counts.origins,
    b.components[1]!.counts.shared,
  ]).toEqual([100, 1, 99]);
  const g = scenario(3);
  Object.assign(g.workload, { keys: 1, duration: 41 });
  g.workload.segments[0]!.rate = 50;
  Object.assign(g.nodes[1]!, { ttl: 6 });
  expect(new Distributed(g).run().components[1]!.counts.expired).toBe(2);
  const r = new Distributed(scenario(13)).run();
  expect(r.components[2]!.counts.reads).toBeUndefined();
  expect(r.components[2]!.counts.writes).toBeGreaterThan(0);
});
test("D ack at enqueue, finite room, dead letters", () => {
  const g = scenario(6);
  g.workload.segments[0]!.kind = "burst";
  Object.assign(g.nodes[2]!, { failure: 1 });
  const r = new Distributed(g).run();
  expect(r.counts).toMatchObject({
    published: 100,
    accepted: 42,
    refused: 58,
    dead: 42,
    redelivered: 84,
  });
  expect(r.stock.jobs).toBe(0);
  g.workload.duration = 1;
  const b = new Distributed(g).run();
  expect(b.latency.meanMs).toBe(0);
  expect(b.stock.jobs).toBe(42);
});
test("D measured service latency", () => {
  const g = scenario(0);
  g.workload.duration = 10;
  expect(new Distributed(g).run().latency.meanMs).toBe(8);
});
test("E deadline priority and bounded retries", () => {
  const g = scenario(0);
  Object.assign(g.retry, { timeout: 8, base: 2, retries: 2 });
  g.workload.segments[0]!.rate = 1;
  g.workload.duration = 100;
  const r = new Distributed(g).run();
  expect(r.trace.filter((e) => e.event === "attempt").map((e) => e.at)).toEqual(
    [0, 10, 22],
  );
  expect(r.counts).toMatchObject({
    timedOut: 1,
    success: 0,
    timeouts: 3,
    wastedMs: 24,
  });
  g.retry.deadline = 10;
  expect(new Distributed(g).run().counts).toMatchObject({
    attempts: 1,
    deadlines: 1,
  });
});
test("E token and breaker", () => {
  expect(new Distributed(scenario(9)).run().counts.rejected).toBe(90);
  const g = scenario(10),
    d = new Distributed(g).run();
  expect(d.components[1]!.counts.blocked).toBeGreaterThan(0);
  expect(d.components[1]!.counts.probeFail).toBeGreaterThan(0);
});
test("F all and first success", () => {
  const g = scenario(11);
  g.workload.segments[0]!.rate = 1;
  g.workload.duration = 100;
  expect(new Distributed(g).run().latency.meanMs).toBe(14);
  Object.assign(g.nodes[1]!, { join: "first" });
  const r = new Distributed(g).run();
  expect(r.latency.meanMs).toBe(8);
  expect(r.counts).toMatchObject({
    children: 2,
    joined: 2,
    roots: 1,
    success: 1,
  });
});
