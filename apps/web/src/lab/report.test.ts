import { test, expect } from "vitest";
import { demo } from "./demos";
import { execute } from "./execute";
import { trial, snapshot, defaults } from "./model";
import { exportText } from "./report";
import { roots } from "./trace";
import { example } from "../editor";
test("escape titles and retain trace relationships and SLO status", async () => {
  const t = trial({ ...demo(6)[0]!, name: "=<script>" }),
    r = await execute(t.spec, 42);
  t.status = "cancelled";
  t.reps = [r];
  expect(exportText([t], "html")).not.toContain("<script>");
  expect(exportText([t], "csv")).toContain("'=<script>");
  expect(JSON.parse(exportText([t], "json")).runs[0].objective).toBe(
    "incomplete",
  );
  expect(roots(r.trace, "all", 0)[0]!.events.some((e) => e.parent > 0)).toBe(
    true,
  );
});
test("serial warm boundary and outcome unaffected by retention", async () => {
  const s = snapshot(example(0).model, defaults);
  const r = await execute(s, 42),
    b = await execute(s, 42, false);
  expect(r.identity).toBe(b.identity);
  expect(r.series.some((p) => p.at === 10000)).toBe(true);
  expect(r.series.at(-1)!.at).toBe(60000);
  expect(r.trace.length).toBeGreaterThan(0);
});
