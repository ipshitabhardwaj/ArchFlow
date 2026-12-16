import { scenario } from "@archflow/contracts";
import { expect, test } from "vitest";
import { defaults, snapshot, trial } from "./model";
import { sweep, values } from "./sweep";
import { execute, cost } from "./execute";
import { capacity, pareto, verdict } from "./analysis";
const s = snapshot(scenario(1), {
  ...defaults,
  seeds: [10],
  cost: { instance: 4, slot: 2, sql: 1, key: 0, worker: 1 },
});
const a = { axis: "rate", mode: "linear", text: "100,900,3" };
test("validated bounded grid and cost", () => {
  expect(values({ ...a, mode: "log", text: "1,100,3" })).toEqual([1, 10, 100]);
  const p = sweep(s, [
    a,
    { axis: "router.instances", mode: "list", text: "1,2,3" },
  ]);
  expect(p).toHaveLength(9);
  expect(cost(p[2]!)).toBe(24);
  expect(cost(s)).toBe(16);
  expect(() => sweep(s, [{ ...a, text: "1,25,25" }])).toThrow();
  expect(() => sweep(s, [{ ...a, axis: "router.instances" }])).toThrow();
});
test("capacity bounds preserve nonmonotonicity and exclude limited runs", async () => {
  const runs = sweep(s, [a]).map(trial);
  for (const t of runs) {
    t.reps = [await execute(t.spec, 10)];
    t.status = "completed";
  }
  expect(capacity(runs)[0]).toMatchObject({
    highest: 500,
    firstFail: 900,
    next: 900,
  });
  const first = runs[0]!,
    r = first.reps[0]!;
  r.metrics.p95 = null;
  expect(verdict(first)).toBe("insufficient");
  r.metrics.p95 = 200;
  expect(capacity(runs)[0]!.reversal).toBe(true);
  r.metrics.p95 = 1;
  r.metrics.success = 0;
  expect(verdict(first)).toBe("fail");
  first.status = "limited";
  expect(verdict(first)).toBe("limited");
  first.status = "cancelled";
  expect(verdict(first)).toBe("incomplete");
  expect(pareto(runs, "p95", "throughput")).toBeNull();
});
test("strict dominance preserves ties and competing objectives", async () => {
  const r = await execute(s, 10);
  const list = [
    [1, 4],
    [1, 4],
    [2, 3],
    [2, 5],
  ].map(([x, y]) => ({
    ...trial(s),
    status: "completed" as const,
    reps: [{ ...r, metrics: { ...r.metrics, cost: x!, throughput: y! } }],
  }));
  expect(pareto(list, "cost", "throughput")!.map((v) => v.front)).toEqual([
    true,
    true,
    false,
    true,
  ]);
});
