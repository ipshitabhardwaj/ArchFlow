import { test, expect } from "vitest";
import { scenario } from "@archflow/contracts";
import { snapshot, defaults, trial, decodeSpec } from "./model";
import { pack, unpack } from "./storage";
test("B snapshot and archive isolate the source, preserve identity and reject damaged records", async () => {
  const m = scenario(1),
    s = snapshot(m, defaults),
    a = trial(s),
    b = trial(s);
  m.nodes.splice(0);
  expect(Object.isFrozen(s.manifest.workload)).toBe(true);
  expect(a.id).not.toBe(b.id);
  expect(decodeSpec(JSON.parse(JSON.stringify(s)))).toEqual(s);
  expect(() => snapshot(s.manifest, { ...defaults, seeds: [1, 1] })).toThrow();
  a.status = "cancelled";
  const data = await pack(a);
  expect(await unpack(data)).toEqual(a);
  await expect(unpack({ ...data, body: data.body + " " })).rejects.toThrow();
});
