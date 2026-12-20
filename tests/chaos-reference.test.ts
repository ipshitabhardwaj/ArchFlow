import { test, expect } from "vitest";
import { scenario, type Chaos, type Fault } from "@archflow/contracts";
import { Distributed } from "../packages/simulation-engine/src/distributed.js";
// Independent integer tick model. All fixtures have an instantaneous source
// link and integer gaps. No callbacks, heap, routing or production state.
function reference(
  rate: number,
  slots: number,
  room: number,
  d: number,
  end: number,
  kind: string,
  on: number,
  off: number,
  worker: boolean,
) {
  let success = 0,
    failed = 0,
    rejected = 0,
    queue = 0,
    acked = 0,
    generated = 0,
    units = 1,
    delta = 0,
    ready = -1,
    nextAllowed = 0;
  let ends: number[] = [];
  const starts: number[] = [],
    decisions: number[] = [];
  for (let t = 0; t < end; t++) {
    const fault = t >= on && t < off;
    if (kind === "scale") {
      if (t === ready) {
        if (delta > 0) units++;
        delta = 0;
      }
      if (t && t % 5 === 0 && !delta && t >= nextAllowed) {
        if (queue >= 2 && units < 3) delta = 1;
        if (!queue && units > 1) {
          delta = -1;
          units--;
        }
        if (delta) {
          ready = t + 3;
          nextAllowed = t + 10;
          decisions.push(t);
        }
      }
    }
    const offline = fault && kind === "outage";
    const cap = offline ? 0 : fault && kind === "capacity" ? 1 : units * slots;
    const begin = () => {
      starts.push(t);
      ends.push(t + (fault && kind === "slow" ? 2 * d : d));
    };
    const fill = () => {
      while (queue > 0 && ends.length < cap) {
        queue--;
        begin();
      }
    };
    fill();
    const completed = ends.filter((e) => e === t).length;
    ends = ends.filter((e) => e !== t);
    if (worker) acked += completed;
    else success += completed;
    fill();
    if (t % (1000 / rate) === 0) {
      generated++;
      if ((offline && !worker) || (fault && kind === "disconnect")) {
        failed++;
        continue;
      }
      if (ends.length < cap) begin();
      else if (queue < room) queue++;
      else {
        rejected++;
        continue;
      }
      if (worker) success++;
    }
  }
  return {
    generated,
    success,
    acked,
    rejected,
    failed,
    queue,
    active: ends.length,
    starts,
    decisions,
  };
}
test("1750 tick reference cases across outage, capacity, slow service, link and scaling models", () => {
  for (let seed = 1; seed <= 1750; seed++) {
    let x = seed;
    const pick = (n: number) => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      return x % n;
    };
    const family = seed % 7,
      worker = family === 3 || family === 6;
    const g = scenario(worker ? 6 : family === 1 || family === 2 ? 2 : 0);
    const node = g.nodes.at(-1)!,
      slots = 2 + pick(2),
      room = pick(6),
      d = 3 + pick(18),
      rate = [100, 200, 250, 500][pick(4)]!,
      end = 70 + pick(30),
      on = pick(28),
      off = on + 1 + pick(50);
    g.seed = seed;
    g.workload.duration = end;
    g.workload.segments[0]!.rate = rate;
    Object.assign(
      node,
      { slots, service: { kind: "fixed", ms: d } },
      worker ? { failure: 0 } : { waiting: room },
    );
    if (worker) Object.assign(g.nodes[1]!, { capacity: room });
    const kind = (
      [
        "outage",
        "capacity",
        "slow",
        "outage",
        "disconnect",
        "scale",
        "scale",
      ] as const
    )[family]!;
    const faults: Fault[] =
      kind === "scale"
        ? []
        : [
            {
              id: "f",
              kind,
              start: on,
              duration: off - on,
              restart: 0,
              target: kind === "disconnect" ? "web:next:api" : node.id,
              work: kind === "disconnect" ? "dispatch" : "finish",
              value: kind === "slow" ? 2 : 1,
            },
          ];
    const p: Chaos = {
      version: 1,
      faults,
      health: null,
      scale:
        kind === "scale"
          ? {
              target: node.id,
              min: 1,
              max: 3,
              step: 1,
              interval: 5,
              cooldown: 10,
              startup: 3,
              drain: 3,
              up: 2,
              down: 0,
              unitCost: 1,
            }
          : null,
      recovery: { bin: 10, sustain: 2, success: 0.95, throughput: 1 },
    };
    const sim = new Distributed(g, p),
      r = sim.run(),
      c = r.counts,
      a = r.components.at(-1)!;
    expect(
      {
        generated: c.roots,
        success: c.success,
        acked: c.acked,
        rejected: c.rejected,
        failed: c.failed,
        queue: a.queued,
        active: a.active,
        starts: r.trace.filter((e) => e.event === "start").map((e) => e.at),
        decisions: r
          .resilience!.transitions.filter((e) =>
            ["draining", "starting"].includes(e.event),
          )
          .map((e) => e.at),
      },
      "seed " + seed,
    ).toEqual(reference(rate, slots, room, d, end, kind, on, off, worker));
  }
}, 120000);
