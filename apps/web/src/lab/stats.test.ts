import { test, expect } from "vitest";
import { change, stats, compare } from "./stats";
import { trial, snapshot, defaults } from "./model";
import { scenario } from "@archflow/contracts";
import { execute } from "./execute";
test("sample SD and t intervals use replication units", () => {
  const s = stats([1, 3, 2, null, NaN]);
  expect(s).toMatchObject({
    mean: 2,
    sd: 1,
    median: 2,
    valid: 3,
    min: 1,
    max: 3,
  });
  // df 2 CDF = .5+x/(2 sqrt(2+x²))
  expect(s.ci![1]).toBeCloseTo(
    2 + Math.sqrt((2 * 0.95 ** 2) / (1 - 0.95 ** 2) / 3),
    5,
  );
  expect(stats([]).mean).toBeNull();
  expect(stats([3]).ci).toBeNull();
  expect(stats([1, 2, 4, 7]).median).toBe(3);
  expect(change(0, 1)).toEqual({ delta: 1, percent: null });
  expect(change(4, 3).percent).toBe(-25);
});
test("paired per-run P95 differences align by seed", async () => {
  const a = trial(snapshot(scenario(0), defaults)),
    b = trial(a.spec),
    r = await execute(a.spec, 42);
  a.status = b.status = "completed";
  a.reps = [1, 3, 8].map((p95, i) => ({
    ...r,
    seed: i + 42,
    metrics: { ...r.metrics, p95 },
  }));
  b.reps = a.reps
    .map((x, i) => ({
      ...x,
      metrics: { ...x.metrics, p95: x.metrics.p95! + i },
    }))
    .reverse();
  expect(compare(a, b, "p95").paired).toMatchObject({
    mean: 1,
    sd: 1,
    valid: 3,
  });
  b.status = "limited";
  expect(compare(a, b, "p95").delta).toBeNull();
});
