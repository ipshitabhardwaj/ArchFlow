import { expect, test } from "vitest";
import {
  Simulation,
  canonical,
  type Result,
} from "../packages/simulation-engine/src/index.js";
import { parseManifest } from "@archflow/contracts";
import {
  Stream,
  streamSeed,
} from "../packages/simulation-engine/src/random.js";
import { fixture } from "./fixture.js";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import fc from "fast-check";

function stock(r: Result) {
  const { global: g, observation: w } = r;
  expect(g.generated).toBe(
    g.completed + g.failed + g.cancelled + g.dropped + g.inFlight,
  );
  expect(w.generated + w.initialInFlight).toBe(
    w.completed + w.dropped + w.failed + w.cancelled + w.finalInFlight,
  );
  expect(
    r.transit + r.components.reduce((n, c) => n + c.active + c.depth, 0),
  ).toBe(g.inFlight);
  for (const c of r.components) {
    expect(c.arrivals).toBe(c.admissions + c.rejections);
    expect(c.depth).toBeGreaterThanOrEqual(0);
    expect(c.active).toBeLessThanOrEqual(c.capacity);
  }
}
function chain() {
  const m = fixture(100, 16, 1, 4);
  m.workload.warmupMs = 15;
  m.architecture.nodes.push({
    id: "db",
    kind: "sql",
    connections: 1,
    queueCapacity: 2,
    service: { kind: "fixed", ms: 24 },
  });
  m.architecture.edges.push({
    kind: "request",
    from: "stage",
    to: "db",
    delayMs: 4,
  });
  return m;
}
test("every legal budget prefix and cancellation preserve the exact committed state", () => {
  const m = chain();
  const baseline = new Simulation(m, 10);
  for (let i = 0; !baseline.inspect().reason; i++) {
    const before = baseline.result();
    const budget = chain();
    budget.limits.maxEvents = i;
    const s = new Simulation(i < 10 ? m : budget, 10);
    if (i) s.batch(i);
    if (i < 10) s.cancel();
    const r = s.result();
    expect(r.reason).toBe(i < 10 ? "cancelled" : "maxEvents");
    stock(r);
    expect({ ...r, manifest: m, reason: null, state: before.state }).toEqual(
      before,
    );
    expect(s.traces()).toEqual(baseline.traces());
    s.reset();
    expect(s.inspect().processed).toBe(0);
    expect(s.run()).toEqual(new Simulation(i < 10 ? m : budget).run());
    baseline.step();
  }
});
test.each(["maxPending", "maxInFlight", "maxSamples", "invalidState"] as const)(
  "preflight %s leaves atomic prefix and reset",
  (kind) => {
    const m = chain();
    if (kind === "invalidState")
      m.architecture.edges[1]!.delayMs = Number.MIN_VALUE;
    else m.limits[kind] = kind === "maxPending" ? 3 : 1;
    const s = new Simulation(m, 10);
    const r = s.run();
    expect(r.reason).toBe(kind);
    stock(r);
    const control = chain();
    const other = new Simulation(control, 10);
    if (r.processed) other.batch(r.processed);
    const prefix = other.result();
    expect(r.components).toEqual(prefix.components);
    expect(r.observation).toEqual(prefix.observation);
    expect(r.global).toEqual(prefix.global);
    expect(r.next).toEqual(prefix.next);
    expect(s.traces()).toEqual(other.traces());
    s.reset();
    expect(s.run()).toEqual(r);
  },
);
test("pending cap blocks release and queued restart together", () => {
  // At 22, root 1 finishes, 2 waits, 3 travels until 26 and arrival 4 is due at 30.
  const m = chain();
  m.architecture.edges[0]!.delayMs = 6;
  m.limits.maxPending = 3;
  const s = new Simulation(m, 10);
  const r = s.run();
  expect(r.reason).toBe("maxPending");
  expect(r.next?.kind).toBe("serviceCompleted");
  expect(r.next?.atMs).toBe(22);
  expect(r.pending).toBe(3);
  expect(r.transit).toBe(1);
  expect(r.components[0]!.active).toBe(1);
  expect(r.components[0]!.completions).toBe(0);
  stock(r);
  expect(r.components[0]!.depth).toBeGreaterThan(0);
});
test("successful latencies absent when every measured exit is a rejection", () => {
  const m = fixture(31, 100, 1, 0);
  m.workload.warmupMs = 10;
  const r = new Simulation(m).run();
  expect(r.observation).toMatchObject({
    initialInFlight: 1,
    generated: 3,
    dropped: 3,
    completed: 0,
    throughput: 0,
    dropRate: 1,
    errorRate: 1,
    latency: {
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
      maxMs: null,
      meanMs: null,
    },
    probabilityWait: null,
    meanWaitMs: null,
    meanServiceMs: null,
  });
  stock(r);
});
test("one millisecond window and ties at the warm-up boundary", () => {
  const m = fixture(31, 15);
  m.workload.warmupMs = 30;
  const s = new Simulation(m, 4);
  const log = [];
  while (!s.inspect().reason) {
    s.step();
    for (const e of s.observations())
      if (e.atMs === 30) log.push([e.kind, e.requestId]);
  }
  expect(log).toEqual([
    ["served", 2],
    ["completed", 2],
    ["started", 3],
    ["arrived", 4],
    ["routed", 4],
    ["delivered", 4],
    ["queued", 4],
  ]);
  expect(s.result().observation).toMatchObject({
    offeredPerSecond: 1000,
    throughput: 1000,
    meanWaitMs: 10,
    meanServiceMs: 15,
    latency: { meanMs: 20 },
    initialInFlight: 2,
    finalInFlight: 2,
  });
});
test("admission cohort excludes rejected visits and includes censored waiters", () => {
  const r = new Simulation(fixture()).run();
  expect(r.components[0]!.probabilityWait).toBe(4 / 5);
  expect(r.observation.probabilityWait).toBe(4 / 5);
});
test("trace offset excludes earlier roots even when they finish after threshold", () => {
  const m = fixture(6000);
  m.workload.warmupMs = 1000;
  const s = new Simulation(m, 256, 1000);
  const expected = new Simulation(m).run();
  expect(s.run()).toEqual(expected);
  const traces = s.traces();
  expect(traces).toHaveLength(256);
  expect(traces[0]).toMatchObject({ id: 101, arrivalMs: 1000 });
  expect(traces.at(-1)!.id).toBe(356);
  expect(traces.every((t) => t.outcome !== "inFlight")).toBe(true);
  s.reset();
  s.batch(10);
  s.pause();
  s.resume();
  s.run();
  expect(s.traces()).toEqual(traces);
  for (const start of [NaN, -1, Infinity, 6001])
    expect(() => new Simulation(m, 3, start)).toThrow();
});
test("stable stream keys reject a known FNV collision", () => {
  const ids = ["nk9tcwi", "n1thjj6p"];
  for (const id of ids) expect(streamSeed("42/service/" + id)).toBe(1676764563);
  const m = chain();
  ids.forEach((id, i) => {
    m.architecture.nodes[i + 1]!.id = id;
    m.architecture.edges[i]!.to = id;
  });
  m.architecture.edges[1]!.from = ids[0]!;
  expect(() => new Simulation(m)).toThrow(/collision/);
});
test("open PRNG endpoints and large-clock precision stop", () => {
  const rng = new Stream(-0x6d2b79f5 >>> 0);
  expect(rng.uniform()).toBe(0.5 / 4294967296);
  const m = fixture(86000000, 0.001, 1, 0, 1e-10);
  m.workload.ratePerSecond = 0.001;
  const r = new Simulation(m).run();
  expect(r.reason).toBe("invalidState");
  expect(r.next!.atMs).toBeGreaterThan(1000000);
  stock(r);
});
test("architecture order changes configuration identity, not stage histories", () => {
  const base = JSON.parse(readFileSync("examples/manifest.json", "utf8"));
  const a = new Simulation(base, 30);
  base.architecture.nodes.reverse();
  base.architecture.edges.reverse();
  const b = new Simulation(base, 30);
  const x = a.run(),
    y = b.run();
  expect(a.traces()).toEqual(b.traces());
  expect(x.global).toEqual(y.global);
  expect(x.components).toEqual(y.components.slice().reverse());
  expect(canonical(x)).not.toEqual(canonical(y));
  const hash = (r: Result) =>
    createHash("sha256").update(canonical(r)).digest("hex");
  expect(hash(Object.fromEntries(Object.entries(x).reverse()) as Result)).toBe(
    hash(x),
  );
  expect(hash({ ...x, manifest: { ...x.manifest, seed: 0 } })).not.toBe(
    hash(x),
  );
  expect(JSON.parse(canonical(x))).toEqual(x);
});
test("bounded malformed JSON and runtime data fuzz", () => {
  const raw = JSON.stringify(fixture());
  for (const x of [
    "",
    "null",
    "{",
    raw.repeat(1000),
    "[".repeat(12000) + "]".repeat(12000),
  ])
    expect(() => parseManifest(x)).toThrow();
  const m = parseManifest(raw);
  expect(Reflect.set(m.workload, "durationMs", 0)).toBe(false);
  const circular = { ...fixture(), nested: {} };
  circular.nested = circular;
  const getter = fixture();
  let reads = 0;
  Object.defineProperty(getter, "seed", {
    get() {
      reads++;
      return 1;
    },
  });
  for (const data of [
    circular,
    getter,
    { ...m, extra: undefined },
    { ...m, version: 3 },
    { ...m, workload: {} },
    { ...m, seed: NaN },
    { ...m, seed: Infinity },
    { ...m, seed: Number.MAX_VALUE },
    { ...m, architecture: { nodes: new Array(100000) } },
  ])
    expect(() => new Simulation(data as typeof m)).toThrow();
  expect(reads).toBe(0);
  fc.assert(
    fc.property(fc.jsonValue({ maxDepth: 5 }), (value) => {
      expect(() =>
        parseManifest(JSON.stringify({ ...m, unrecognized: value })),
      ).toThrow();
    }),
    { seed: 4567, numRuns: 300 },
  );
});
