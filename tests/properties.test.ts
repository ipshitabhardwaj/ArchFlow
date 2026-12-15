import { test, expect } from "vitest";
import fc from "fast-check";
import {
  Simulation,
  canonical,
} from "../packages/simulation-engine/src/index.js";
import { fixture } from "./fixture.js";

test("random serial models conserve roots at each pop and replay across controls", () => {
  const stage = fc.record({
    app: fc.boolean(),
    slots: fc.integer({ min: 1, max: 5 }),
    queue: fc.integer({ min: 0, max: 10 }),
    delay: fc.integer({ min: 0, max: 5 }),
    ms: fc.integer({ min: 1, max: 15 }),
    fixed: fc.boolean(),
  });
  fc.assert(
    fc.property(
      fc.array(stage, { minLength: 1, maxLength: 5 }),
      fc.integer({ min: 1, max: 500 }),
      fc.boolean(),
      fc.nat(40),
      fc.nat(1000000),
      fc.integer({ min: 1, max: 17 }),
      (nodes, rate, constant, warm, seed, size) => {
        const m = fixture(70);
        m.seed = seed;
        m.workload = {
          ...m.workload,
          warmupMs: warm,
          ratePerSecond: rate,
          arrivals: constant ? "constant" : "poisson",
        };
        m.architecture.nodes.length = 1;
        m.architecture.edges = [];
        let from = "source";
        for (const [i, n] of nodes.entries()) {
          const id = "node" + i;
          const common = {
            id,
            queueCapacity: n.queue,
            service: n.fixed
              ? { kind: "fixed" as const, ms: n.ms }
              : { kind: "exponential" as const, meanMs: n.ms },
          };
          m.architecture.nodes.push(
            n.app
              ? { ...common, kind: "app", workers: n.slots }
              : { ...common, kind: "sql", connections: n.slots },
          );
          m.architecture.edges.push({
            kind: "request",
            from,
            to: id,
            delayMs: n.delay,
          });
          from = id;
        }
        const s = new Simulation(m, 256);
        let now = 0;
        const arrivals = new Map<number, number>();
        while (!s.inspect().reason) {
          s.step();
          const {
            nowMs,
            components,
            global: g,
            transit,
            observation: w,
          } = s.result();
          if (nowMs < now) throw Error("retrograde");
          now = nowMs;
          for (const e of s.observations()) {
            if (e.kind === "arrived") arrivals.set(e.requestId, e.atMs);
            if (e.kind === "completed" || e.kind === "rejected") {
              if (
                !(arrivals.get(e.requestId)! <= e.atMs) ||
                !arrivals.delete(e.requestId)
              )
                throw Error("invalid exit");
            }
          }
          if (
            arrivals.size !== g.inFlight ||
            g.generated !==
              g.completed + g.failed + g.dropped + g.cancelled + g.inFlight
          )
            throw Error("roots");
          if (
            w.initialInFlight + w.generated !==
            w.completed + w.dropped + w.finalInFlight
          )
            throw Error("window");
          if (
            transit +
              components.reduce((sum, c) => sum + c.depth + c.active, 0) !==
            g.inFlight
          )
            throw Error("stock");
          for (const c of components) {
            if (
              c.depth < 0 ||
              c.active < 0 ||
              c.active > c.capacity ||
              (c.utilization !== null &&
                !(c.utilization >= 0 && c.utilization <= 1))
            )
              throw Error("bounds");
          }
        }
        expect(s.state).toBe("completed");
        const reference = canonical(s.result());
        const other = new Simulation(m);
        while (!other.inspect().reason) other.batch(size);
        expect(canonical(other.result())).toBe(reference);
        s.reset();
        expect(canonical(s.run())).toBe(reference);
      },
    ),
    { numRuns: 150, seed: 20261215 },
  );
}, 30000);
