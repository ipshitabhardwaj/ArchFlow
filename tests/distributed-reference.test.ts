import { expect, test } from "vitest";
import { Distributed } from "@archflow/simulation-engine";
import {
  scenario,
  fixed,
  component,
  wire,
  cases,
  type Graph,
} from "@archflow/contracts";
function rng(seed: number) {
  return (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
}
function burst(index: number, count: number, seed: number) {
  const g = scenario(index);
  g.seed = seed;
  g.workload.duration = 10000;
  Object.assign(g.workload.segments[0]!, { kind: "burst", count });
  return g;
}
function simulate(g: Graph) {
  const r = new Distributed(g).run();
  expect(r.reason).toBe("horizon");
  return r;
}
const times = 400;
test("seed 25 expiration at the replacement fill precedes eviction", () => {
  const g = scenario(3);
  g.seed = 25;
  Object.assign(g.workload, { keys: 12, duration: 12 });
  g.workload.segments[0]!.rate = 100;
  Object.assign(g.nodes[1]!, { capacity: 1, ttl: 10, miss: 0, hit: 0 });
  Object.assign(g.nodes[2]!, { service: fixed(1) });
  const r = simulate(g);
  const reads = r.trace.filter((x) => x.event === "read");
  expect(reads.map((x) => [x.at, x.key])).toEqual([
    [0, 10],
    [10, 8],
  ]);
  expect(r.components[1]!.counts.expired).toBe(1);
  expect(r.components[1]!.counts.evictions ?? 0).toBe(0);
});
test("400 branching capacity oracles", () => {
  const rand = rng(311);
  for (let i = 0; i < times; i++) {
    const n = 20 + i,
      w = 1 + rand(8),
      q = rand(32),
      g = burst(1, n, i);
    for (const m of g.nodes)
      if (m.kind === "app") Object.assign(m, { slots: w, waiting: q });
    const r = simulate(g),
      left = Math.ceil(n / 2);
    expect(r.components[1]!.routes).toEqual({ east: left, west: n - left });
    expect(r.counts.success).toBe(
      Math.min(w + q, left) + Math.min(w + q, n - left),
    );
  }
}, 60000);
test("400 cache comparisons against offline last-use list", () => {
  const rand = rng(312);
  for (let i = 0; i < times; i++) {
    const g = scenario(3);
    g.seed = i;
    g.workload.keys = 2 + rand(20);
    g.workload.duration = 400;
    g.workload.segments[0]!.rate = 100;
    const cap = 1 + rand(8),
      ttl = 1 + rand(80);
    Object.assign(g.nodes[1]!, { capacity: cap, ttl, miss: 0, hit: 0 });
    Object.assign(g.nodes[2]!, { service: fixed(1) });
    const r = simulate(g);
    let live: { k: number; end: number }[] = [],
      hits = 0,
      evictions = 0;
    for (const e of r.trace.filter((x) => x.event === "read")) {
      live = live.filter((x) => x.end > e.at);
      const idx = live.findIndex((x) => x.k === e.key);
      if (idx >= 0) {
        hits++;
        live.push(live.splice(idx, 1)[0]!);
      } else {
        // The origin returns one ms after lookup. Expiration at fill wins.
        live = live.filter((x) => x.end > e.at + 1);
        if (live.length === cap) {
          live.shift();
          evictions++;
        }
        live.push({ k: e.key, end: e.at + 1 + ttl });
      }
    }
    const m = r.components[1]!.counts;
    expect([m.hits ?? 0, m.evictions ?? 0, m.misses ?? 0]).toEqual([
      hits,
      evictions,
      40 - hits,
    ]);
  }
}, 60000);
test("400 independent geometric schedules", () => {
  const rand = rng(313);
  for (let i = 0; i < times; i++) {
    const g = burst(0, 1, i),
      timeout = 1 + rand(30),
      base = 1 + rand(40),
      cap = 1 + rand(100),
      retries = 1 + rand(7);
    Object.assign(g.retry, { timeout, base, cap, retries });
    Object.assign(g.nodes[1]!, { service: fixed(100), slots: 10 });
    const r = simulate(g),
      expected = [0];
    let delay = base;
    for (let k = 0; k < retries; k++) {
      expected.push(expected.at(-1)! + timeout + Math.min(cap, delay));
      delay *= 2;
    }
    expect(
      r.trace.filter((e) => e.event === "attempt").map((e) => e.at),
    ).toEqual(expected);
    expect(r.counts.timedOut).toBe(1);
  }
}, 60000);
test("400 independent batch consumer schedules", () => {
  const rand = rng(314);
  for (let i = 0; i < times; i++) {
    const n = 10 + i,
      g = burst(6, n, i),
      slots = 1 + rand(10),
      q = rand(80),
      d = 1 + rand(20);
    Object.assign(g.nodes[1]!, { capacity: q });
    Object.assign(g.nodes[2]!, { slots, failure: 0, service: fixed(d) });
    g.workload.duration = 1 + rand(200);
    const r = simulate(g),
      accepted = Math.min(n, q + slots),
      jobs = Math.min(
        accepted,
        Math.floor((g.workload.duration - 1) / d) * slots,
      );
    expect([r.counts.acked, r.counts.refused, r.stock.jobs]).toEqual([
      jobs,
      n - accepted,
      accepted - jobs,
    ]);
  }
}, 60000);
test("400 fork timelines", () => {
  const rand = rng(315);
  for (let i = 0; i < times; i++) {
    const g = burst(11, 1, i),
      a = rand(500),
      b = rand(500);
    Object.assign(g.nodes[1]!, { join: i % 2 ? "first" : "all" });
    Object.assign(g.nodes[2]!, { service: fixed(a) });
    Object.assign(g.nodes[3]!, { service: fixed(b) });
    const r = simulate(g);
    expect(r.latency.meanMs).toBe(i % 2 ? Math.min(a, b) : Math.max(a, b));
    expect(r.counts.joined).toBe(2);
  }
}, 60000);
test("weighted cycles, least active and dedicated random", () => {
  const g = burst(1, 10000, 1);
  Object.assign(g.nodes[1]!, { policy: "weighted" });
  g.edges[1]!.weight = 3;
  expect(simulate(g).components[1]!.routes.east).toBe(7500);
  g.edges[1]!.weight = 1;
  Object.assign(g.nodes[1]!, { policy: "random" });
  for (const seed of [1, 2, 3]) {
    g.seed = seed;
    expect(
      Math.abs(simulate(g).components[1]!.routes.east! / 10000 - 0.5),
    ).toBeLessThanOrEqual(0.03);
  }
  const x = scenario(1);
  Object.assign(x.nodes[1]!, { policy: "leastActive" });
  Object.assign(x.nodes[2]!, { service: fixed(60) });
  const routes = simulate(x).components[1]!.routes;
  expect(routes.west!).toBeGreaterThan(routes.east!);
}, 60000);
test("hash moves only to added member", () => {
  const g = burst(1, 500, 1);
  g.workload.keys = 100000;
  g.workload.skew = 1;
  g.limits.traces = 10000;
  Object.assign(g.nodes[1]!, { policy: "hash" });
  const assignments = () =>
    simulate(g)
      .trace.filter((e) => e.event.startsWith("backend"))
      .map((e) => [e.key, e.event]);
  const old = assignments();
  g.nodes.push(component("app", "north"));
  g.edges.push(wire("router", "north", "backend"));
  const after = assignments();
  expect(old.length).toBe(500);
  expect(after.length).toBe(500);
  let moved = 0;
  after.forEach(([key, to], i) => {
    expect(key).toBe(old[i]![0]);
    if (to !== old[i]![1]) {
      expect(to).toBe("backend → north");
      moved++;
    }
  });
  console.log("Remapped", moved, "of 500 draws");
  expect(moved).toBeGreaterThan(0);
  expect(moved).toBeLessThan(500);
});
test("per-batch conservation and repeatability", () => {
  for (const i of cases.keys()) {
    const g = scenario(i),
      sim = new Distributed(g);
    g.workload.warmup = 1;
    let t = 0;
    while (true) {
      const r = sim.batch(127),
        a = r.counts;
      expect(r.now).toBeGreaterThanOrEqual(t);
      t = r.now;
      expect(a.accepted + a.refused).toBe(a.published);
      expect(Math.min(...Object.values(r.stock))).toBeGreaterThanOrEqual(0);
      expect(a.attempts).toBeLessThanOrEqual(a.roots * (g.retry.retries + 1));
      if (r.reason) break;
    }
    const r = sim.result();
    for (const m of r.components) {
      expect(m.active).toBeLessThanOrEqual(m.slots);
      expect(m.utilization ?? 0).toBeLessThanOrEqual(1);
    }
    expect(r).toEqual(new Distributed(r.manifest).run());
  }
}, 60000);
