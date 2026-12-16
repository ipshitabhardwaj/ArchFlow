import { test, expect } from "vitest";
import { Simulation, canonical } from "@archflow/simulation-engine";
import {
  empty,
  add,
  link,
  remove,
  validate,
  history,
  revision,
  example,
  scenarios,
  imported,
  save,
  restore,
  fmt,
} from "./editor";
import { percent, saturation, filterTraces, status } from "./metrics";
import { receive, command, idle, transition, type Packet } from "./protocol";
const sim = (i = 0) => new Simulation(validate(example(i)).snapshot!, 5, 10000);
test.each(scenarios.map((row, i) => [i, row[0]] as const))(
  "scenario %i %s executes serial-v1",
  (i) => {
    const r = sim(i).run();
    expect(r.complete).toBe(true);
    if (i === 0 || i === 4) expect(saturation(r)).toHaveLength(0);
    if (i === 1 || i === 3)
      expect(saturation(r)[0]?.id).toBe(i === 1 ? "orders" : "api");
  },
);
test("controlled database change preserves input stream", () => {
  const a = sim(1),
    b = sim(2);
  const x = a.run(),
    y = b.run();
  expect(x.manifest.workload).toEqual(y.manifest.workload);
  expect(x.manifest.seed).toBe(y.manifest.seed);
  expect(x.global.generated).toBe(y.global.generated);
  expect(y.global.dropped).toBeLessThan(x.global.dropped);
});
test("layout and labels do not change canonical model output", () => {
  const d = example(0);
  d.layout[1]!.x = -300;
  d.layout[0]!.name = "renamed";
  expect(canonical(new Simulation(validate(d).snapshot!).run())).toBe(
    canonical(sim().run()),
  );
});
test("incomplete drafts can round-trip and cannot execute", () => {
  const d = empty();
  expect(validate(d).snapshot).toBeUndefined();
  expect(imported(JSON.stringify(d))).toEqual(d);
  add(d, "app", { x: 3, y: 12 });
  expect(validate(d).issues.some((q) => q.id === "app1")).toBe(true);
});
test("graph transactions reject branches, loops, merges and dangling links", () => {
  const d = empty();
  const ids = (["client", "app", "sql"] as const).map((k, x) =>
    add(d, k, { x, y: 0 }),
  );
  expect(() => add(d, "client", { x: 0, y: 0 })).toThrow();
  link(d, "app1", "sql1");
  expect(() => link(d, "sql1", "app1")).toThrow(/cycle/);
  expect(() => link(d, "client1", "sql1")).toThrow();
  link(d, "client1", "app1");
  expect(() => link(d, "client1", "sql1")).toThrow();
  expect(() => link(d, "app1", "bad")).toThrow();
  expect(validate(d).snapshot).toBeDefined();
  remove(d, ["app1>sql1"]);
  expect(d.model.architecture.edges).toHaveLength(1);
  remove(d, ids);
  expect(d.model.architecture.edges).toHaveLength(0);
});
test("semantic validation blocks warm-up, ceilings and bad capacity", () => {
  const d = example(1);
  d.model.workload.warmupMs = d.model.workload.durationMs;
  expect(validate(d).snapshot).toBeUndefined();
  d.model.workload.warmupMs = 0;
  d.model.limits.maxEvents = 1;
  expect(validate(d).snapshot).toBeUndefined();
  Object.assign(d.model.architecture.nodes[1]!, { workers: -2 });
  expect(() => imported(JSON.stringify(d))).toThrow();
});
test("commit movement and semantic configuration, undo and branch", () => {
  const d = example(0),
    m = structuredClone(d);
  m.layout[0]!.y = 900;
  const e = structuredClone(m);
  e.model.seed = 12;
  const h = revision(revision(history(d), m), e);
  const undo = revision(h, "undo");
  expect(undo.doc).toEqual(m);
  expect(revision(undo, "redo").doc).toEqual(e);
  expect(revision(undo, d).future.length).toBe(0);
  expect(revision(h, e)).toBe(h);
});
test("manifest and editor imports use strict boundaries", () => {
  const d = example(1);
  expect(imported(JSON.stringify(d.model)).model).toEqual(d.model);
  for (const raw of [
    "{",
    " ".repeat(262145),
    JSON.stringify({ ...d, editorVersion: 4 }),
    JSON.stringify({ ...d, layout: [] }),
    JSON.stringify({ ...d.model, unknown: 1 }),
  ])
    expect(() => imported(raw)).toThrow();
});
test("local data round-trip, corruption and quota failure", () => {
  const data = new Map<string, string>();
  const store = {
    setItem: (k: string, v: string) => data.set(k, v),
    getItem: (k: string) => data.get(k),
  } as unknown as Storage;
  save(store, "local", example(2));
  expect(restore(store, "local")).toEqual(example(2));
  data.set("archflow.v1.local", "broken");
  expect(() => restore(store, "local")).toThrow();
  store.setItem = () => {
    throw Error("Quota");
  };
  expect(() => save(store, "local", example(2))).toThrow(/Quota/);
});
test("detached lightweight gauges keep exact summaries unchanged", () => {
  const s = sim();
  s.batch(1200);
  const before = s.result();
  const gauges = s.occupancy();
  expect(before.components).toMatchObject(gauges);
  gauges[0]!.active = 999;
  expect(s.result()).toEqual(before);
});
function packet(): Packet {
  const s = sim();
  s.batch(12);
  return {
    session: "current",
    id: 2,
    v: 1,
    info: s.inspect(),
    kind: "progress",
    events: s.observations(),
    samples: [],
    gauges: s.occupancy(),
    cpu: 3,
  };
}
test("message IDs and stale session barriers", () => {
  const p = packet();
  expect(receive(p, "previous", 0)).toBeNull();
  expect(receive(p, "current", 2)).toBeNull();
  expect(receive(p, "current", 1)).toBe(p);
  expect(() => receive({ ...p, kind: "completed" }, "current", 0)).toThrow();
  expect(() =>
    receive({ ...p, info: { ...p.info, state: "unexpected" } }, "current", 0),
  ).toThrow();
  expect(() => receive({ ...p, v: 2 }, "current", 0)).toThrow();
  expect(() =>
    command.parse({ v: 1, id: 1, session: "test", kind: "init", limit: 257 }),
  ).toThrow();
});
test("progress is bounded and resume drops paused summaries", () => {
  const p = packet();
  const s = sim();
  s.step();
  s.pause();
  let current = transition(
    idle,
    { ...p, kind: "paused", result: s.result() },
    0,
  );
  expect(current.phase).toBe("paused");
  expect(current.result?.complete).toBe(false);
  for (let i = 0; i < 500; i++)
    current = transition(
      current,
      { ...p, samples: [{ ms: i, generated: i, completed: 0, dropped: 0 }] },
      i,
    );
  expect(current.samples.length).toBeLessThanOrEqual(360);
  expect(current.events.length).toBeLessThanOrEqual(240);
  expect(current.result).toBeUndefined();
  expect(status("limited")).toContain("limit");
  expect(transition(current, { ...p, kind: "cancelled" }, 5).phase).toBe(
    "cancelled",
  );
});
test("retained trace filters and missing measurements", () => {
  const s = sim();
  s.run();
  const t = s.traces()[0]!;
  expect(t.arrivalMs).toBeGreaterThanOrEqual(10000);
  expect(filterTraces(s.traces(), String(t.id), t.outcome)).toEqual([t]);
  expect(filterTraces(s.traces(), "1000000", "")).toHaveLength(0);
  expect(fmt(null)).toBe("—");
  expect(percent(undefined)).toBe("—");
  expect(percent(0)).toBe("0%");
});
