import { demo } from "./demos";
import { diagnose } from "./diagnose";
import { execute } from "./execute";
import { test, expect } from "vitest";
test("actual cold burst and coalescing counterfactual", async () => {
  const pair = demo(3),
    s = pair[0]!,
    a = await execute(s, 42),
    b = await execute(pair[1]!, 42);
  expect(diagnose(s, a)).toContainEqual(
    expect.objectContaining({
      id: "items",
      test: { axis: "items.coalesce", value: 1 },
    }),
  );
  expect(a.metrics.origin).toBe(100);
  expect(b.metrics.origin).toBe(1);
  expect(b.metrics.p95!).toBeLessThan(a.metrics.p95!);
});
