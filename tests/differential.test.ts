import { test, expect } from "vitest";
import { Simulation } from "../packages/simulation-engine/src/index.js";
import { fixture } from "./fixture.js";
import { reference } from "./reference.js";
import fc from "fast-check";
import assert from "node:assert/strict";

test("1200 serial scenarios match independent list calendar, visits and offline metrics", () => {
  const int = (max: number) => fc.integer({ min: 0, max });
  const stage = fc.tuple(int(3), int(5), int(19), int(8), fc.boolean());
  let drops = 0,
    ties = 0;
  fc.assert(
    fc.property(
      fc.array(stage, { minLength: 1, maxLength: 5 }),
      fc.constantFrom(50, 100, 125, 200, 250, 500, 1000),
      int(79),
      int(79),
      (nodes, rate, h, b) => {
        const m = fixture(h + 1);
        m.workload.ratePerSecond = rate;
        m.workload.warmupMs = b % (h + 1);
        m.architecture.nodes.length = 1;
        m.architecture.edges = [];
        nodes.forEach(([slots, queueCapacity, t, delayMs, sql], i) => {
          const id = "n" + i;
          const base = {
            id,
            queueCapacity,
            service: { kind: "fixed" as const, ms: t + 1 },
          };
          m.architecture.nodes.push(
            sql
              ? { ...base, kind: "sql", connections: slots + 1 }
              : { ...base, kind: "app", workers: slots + 1 },
          );
          m.architecture.edges.push({
            kind: "request",
            from: i ? "n" + (i - 1) : "source",
            to: id,
            delayMs,
          });
        });
        const ref = reference(m);
        if (ref.result.global.dropped) drops++;
        if (
          reference(m, true).result.global.dropped !== ref.result.global.dropped
        )
          ties++;
        const s = new Simulation(m, 100),
          log = [];
        while (!s.inspect().reason) {
          s.step();
          for (const e of s.observations()) {
            if (e.kind === "routed" || e.kind === "completed") continue;
            const row = [e.kind, e.requestId, e.nodeId, e.atMs];
            if (e.kind === "started") row.push(e.waitMs);
            if (e.kind === "served") row.push(e.serviceMs);
            if (e.kind === "queued") row.push(e.depth);
            log.push(row);
          }
        }
        assert.deepEqual(log, ref.log);
        assert.deepEqual(
          s.traces().map((t) => t.latencyMs),
          ref.latencies,
        );
        expect(s.result()).toMatchObject(ref.result);
      },
    ),
    { seed: 150042, numRuns: 1200 },
  );
  console.log({ drops, ties });
}, 90000);

test("release priority changes a finite deterministic experiment", () => {
  const m = fixture(106, 10, 1, 0, 15);
  expect(reference(m).result.global.dropped).toBe(5);
  expect(reference(m, true).result.global.dropped).toBe(0);
  expect(new Simulation(m).run()).toMatchObject(reference(m).result);
});
