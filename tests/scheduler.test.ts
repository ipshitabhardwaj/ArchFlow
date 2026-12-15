import { test, expect } from "vitest";
import fc from "fast-check";
import {
  Scheduler,
  advanceTime,
} from "../packages/simulation-engine/src/scheduler.js";
import {
  Stream,
  streamSeed,
} from "../packages/simulation-engine/src/random.js";
import { Latencies } from "../packages/simulation-engine/src/metrics.js";
test("interleaved heap operations agree with sorted insertion-order reference", () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: -4, max: 5 }), {
        minLength: 50,
        maxLength: 300,
      }),
      (ops) => {
        const heap = new Scheduler(300);
        let now = 0,
          seq = 0;
        const list: { atMs: number; sequence: number }[] = [];
        const pop = () => {
          list.sort((a, b) => a.atMs - b.atMs);
          const ref = list.shift();
          const entry = heap.pop();
          if (!ref) expect(entry).toBeUndefined();
          else {
            expect(entry?.sequence).toBe(ref.sequence);
            now = ref.atMs;
          }
          expect(heap.now).toBe(now);
        };
        for (const op of ops) {
          if (op < 0) pop();
          else {
            heap.schedule("arrival", now + op, 1, "x");
            list.push({ atMs: now + op, sequence: seq++ });
          }
        }
        while (list.length) pop();
        expect(heap.size).toBe(0);
      },
    ),
    { seed: 46, numRuns: 100 },
  );
});
test("no retrograde, invalid timestamps or excess pending entries", () => {
  const q = new Scheduler(1);
  expect(q.pop()).toBeUndefined();
  q.schedule("arrival", 3, 1, "x");
  expect(() => q.schedule("arrival", 4, 1, "x")).toThrow(/full/);
  q.pop();
  for (const t of [2, NaN, Infinity, -Infinity])
    expect(() => q.schedule("delivery", t, 1, "x")).toThrow();
  expect(() => advanceTime(1e6, 1e-20)).toThrow();
  expect(() => advanceTime(1, -1)).toThrow();
  expect(() => new Scheduler(0)).toThrow();
});
test("FNV vector and exponential mean, variance and tail", () => {
  expect(streamSeed("hello")).toBe(0x4f9f2cab);
  const stream = new Stream(123);
  for (const m of [0, -1, Infinity, NaN])
    expect(() => stream.exponential(m)).toThrow();
  let sum = 0,
    squares = 0,
    tail = 0;
  const n = 200000;
  for (let i = 0; i < n; i++) {
    const t = stream.exponential(10);
    sum += t;
    squares += t * t;
    if (t > 10) tail++;
  }
  expect(Math.abs(sum / n - 10)).toBeLessThan(0.1);
  expect(Math.abs(squares / n - (sum / n) ** 2 - 100)).toBeLessThan(2);
  expect(Math.abs(tail / n - 1 / Math.E)).toBeLessThan(0.005);
});
test("exact nearest ranks with an even sample and empty latency", () => {
  const lat = new Latencies();
  expect(lat.summary().p99Ms).toBeNull();
  for (let i = 100; i > 0; i--) lat.add(i);
  expect(lat.summary()).toEqual({
    meanMs: 50.5,
    p50Ms: 50,
    p95Ms: 95,
    p99Ms: 99,
    maxMs: 100,
  });
  expect(() => lat.add(-1)).toThrow();
});
