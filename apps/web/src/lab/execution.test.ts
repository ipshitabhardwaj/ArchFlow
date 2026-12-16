import { scenario } from "@archflow/contracts";
import { test, expect } from "vitest";
import { snapshot, defaults, trial } from "./model";
import { Pool } from "./queue";
import { execute } from "./execute";
test("observation does not perturb a stochastic distributed run", async () => {
  const m = scenario(12);
  m.workload.warmup = 111;
  m.workload.segments[0]!.kind = "poisson";
  const a = await execute(snapshot(m, { ...defaults, interval: 1 }), 42);
  const b = await execute(snapshot(m, defaults), 42, false);
  expect(a.identity).toEqual(b.identity);
  expect(a.series.length).toBeLessThanOrEqual(128);
  expect(a.series.find((p) => p.at === 111)).toBeDefined();
  expect(a.trace.length).toBeLessThanOrEqual(512);
  m.limits.traces = 0;
  expect((await execute(snapshot(m, defaults), 42)).metrics).toEqual(a.metrics);
  m.limits.events = 3;
  expect((await execute(snapshot(m, defaults), 42)).status).toBe("limited");
});
test("scheduler retains partial replications, ignores stale messages and terminates workers", async () => {
  const s = snapshot(scenario(0), defaults),
    a = trial(s),
    b = trial(s),
    c = trial(s);
  const workers: Worker[] = [],
    states = new Map(),
    rep = await execute(s, 42);
  let stopped = 0;
  const q = new Pool(
    (t) => states.set(t.id, t),
    () => {
      const w = {
        postMessage() {},
        terminate() {
          stopped++;
        },
      } as unknown as Worker;
      workers.push(w);
      return w;
    },
  );
  q.add([a, b, c]);
  expect(workers.length).toBe(1);
  const emit = () =>
    workers[0]!.onmessage!(
      new MessageEvent("message", { data: { id: a.id, rep } }),
    );
  emit();
  q.cancel(a.id);
  emit();
  expect(states.get(a.id).reps).toHaveLength(1);
  expect(states.get(a.id).status).toBe("cancelled");
  q.cancel();
  expect(stopped).toBe(2);
  expect(states.get(c.id).status).toBe("cancelled");
});
