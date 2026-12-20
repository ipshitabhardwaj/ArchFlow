import { expect, test } from "vitest";
import { scenario } from "@archflow/contracts";
import { snapshot, trial, defaults, decodeSpec } from "./model";
import { execute } from "./execute";
import { pack, unpack } from "./storage";
test("lossy dispatch and recovery archive independently of display settings", async () => {
  const m = scenario(0);
  m.workload.segments[0]!.kind = "poisson";
  const s = snapshot(m, {
    ...defaults,
    seeds: [42],
    chaos: {
      version: 1,
      health: null,
      scale: null,
      recovery: { bin: 250, sustain: 2, success: 0.8, throughput: 20 },
      faults: [
        {
          id: "drop",
          target: "web:next:api",
          kind: "loss",
          work: "dispatch",
          start: 500,
          duration: 1000,
          restart: 0,
          value: 0.5,
        },
      ],
    },
  });
  const r = await execute(s, 42);
  expect(r.metrics.loss!).toBeGreaterThan(0);
  const t = trial(s);
  t.reps = [r];
  t.status = "completed";
  expect(await unpack(await pack(t))).toEqual(t);
  const altered = decodeSpec({ ...s, interval: 73 });
  expect((await execute(altered, 42)).identity).toBe(r.identity);
  expect((await execute(altered, 42, false)).identity).toBe(r.identity);
  m.limits.traces = 0;
  expect(
    (await execute(decodeSpec({ ...s, manifest: m }), 42)).metrics,
  ).toEqual(r.metrics);
  expect(decodeSpec(snapshot(m, defaults)).engine).toBe("distributed-v2.1");
});
