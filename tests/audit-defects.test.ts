import { test, expect } from "vitest";
import {
  Simulation,
  canonical,
} from "../packages/simulation-engine/src/index.js";
import { fixture } from "./fixture.js";
test("A01 replacing the exposed manifest cannot smuggle an unchecked model into reset", () => {
  const s = new Simulation(fixture());
  const original = s.manifest;
  Reflect.set(s, "manifest", { ...fixture(), version: 999 });
  s.reset();
  expect(s.result().manifest).toBe(original);
});
test("A02 unrepresentable diagnostic rates do not change in a JSON round trip", () => {
  const s = new Simulation(fixture(10, 1, 1, 0, Number.MIN_VALUE));
  s.batch(2);
  s.cancel();
  const result = s.result();
  expect(result.observation.offeredPerSecond).toBeNull();
  expect(JSON.parse(canonical(result))).toEqual(result);
});
test("A03 constructor rejects forged non-data models without invoking serialization hooks", () => {
  let calls = 0;
  const obj = {
    ...fixture(),
    seed: Infinity,
    toJSON() {
      calls++;
      return fixture();
    },
  };
  expect(() => new Simulation(obj)).toThrow();
  expect(calls).toBe(0);
});
