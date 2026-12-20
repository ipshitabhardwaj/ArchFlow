import { z } from "zod";
import type { Graph, Link } from "./distributed.js";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/);
const ms = z.int().min(0).max(86400000),
  positive = ms.min(1);
const amount = z.int().min(1).max(128);
export const disruption = z.strictObject({
  id,
  target: z.string().min(1).max(100),
  start: ms,
  duration: positive,
  restart: ms,
  kind: z.enum([
    "outage",
    "slow",
    "capacity",
    "errors",
    "flush",
    "delay",
    "disconnect",
    "loss",
  ]),
  value: z.number().nonnegative().max(3600000),
  work: z.enum(["finish", "interrupt", "fallback", "cold", "dispatch"]),
});
export const chaosSchema = z.strictObject({
  version: z.literal(1),
  faults: z.array(disruption).max(24),
  health: z
    .strictObject({ interval: positive, failures: amount, passes: amount })
    .nullable(),
  scale: z
    .strictObject({
      target: id,
      min: amount,
      max: amount,
      step: amount,
      interval: positive,
      cooldown: positive,
      startup: positive,
      drain: positive,
      up: z.int().min(1).max(10000),
      down: z.int().min(0).max(9999),
      unitCost: z.number().min(0).max(1e9),
    })
    .nullable(),
  recovery: z.strictObject({
    bin: positive,
    sustain: amount,
    success: z.number().positive().max(1),
    throughput: z.number().nonnegative().max(1e6),
  }),
});
export type Chaos = z.infer<typeof chaosSchema>;
export type Fault = z.infer<typeof disruption>;
export const edgeId = (e: Link) => e.from + ":" + e.port + ":" + e.to;
export function parseChaos(g: Graph, input: unknown): Chaos {
  const plan = chaosSchema.parse(input),
    { health, scale, faults, recovery } = plan,
    { duration, warmup } = g.workload;
  const node = (k: string) => g.nodes.find((n) => n.id === k);
  if (Math.ceil((duration - warmup) / recovery.bin) > 128)
    throw Error("Use at most 128 recovery bins");
  for (const p of [health, scale])
    if (p && duration / p.interval > 20000)
      throw Error("Control interval too short");
  if (scale) {
    const n = node(scale.target);
    if (
      !n ||
      !(n.kind === "app" || n.kind === "worker") ||
      scale.min > scale.max ||
      scale.down >= scale.up ||
      scale.max * n.slots > 4096
    )
      throw Error("Invalid scaling target, thresholds or bounds");
  }
  if (health && !g.nodes.some((n) => n.kind === "balance"))
    throw Error("Health probes require a load balancer");
  const seen = new Set<string>(),
    end = new Map<string, number>();
  faults.sort(
    (a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  for (const f of faults) {
    const { target, kind, value, work } = f,
      n = node(target),
      edge = g.edges.find((e) => edgeId(e) === target);
    if (
      seen.has(f.id) ||
      f.start >= duration ||
      f.start < (end.get(target) ?? 0)
    )
      throw Error("Duplicate ID, overlap or start outside horizon: " + f.id);
    seen.add(f.id);
    end.set(target, f.start + f.duration + f.restart);
    if (f.restart && kind !== "outage")
      throw Error("Restart delay requires an outage");
    const supported = () => {
      if (edge)
        return (
          edge.port !== "job" &&
          work === "dispatch" &&
          ((kind === "delay" && value > 0) ||
            (kind === "loss" && value > 0 && value <= 1) ||
            (kind === "disconnect" && value === 1))
        );
      if (!n) return false;
      if (n.kind === "cache")
        return (
          value === 1 &&
          ((kind === "flush" && work === "cold") ||
            (kind === "outage" && (work === "cold" || work === "fallback")))
        );
      if (!("slots" in n)) return false;
      if (kind === "outage")
        return (
          value === 1 &&
          (work === "finish" || (n.kind === "worker" && work === "interrupt"))
        );
      if (work !== "finish") return false;
      if (kind === "capacity")
        return (
          Number.isInteger(value) &&
          value >= 1 &&
          value < n.slots * (scale?.target === target ? scale.min : 1)
        );
      if (kind === "errors")
        return n.kind === "external" && value > n.failure && value <= 1;
      return kind === "slow" && value > 1 && value <= 1000;
    };
    if (!supported())
      throw Error("Unsupported target, severity or work policy: " + f.id);
  }
  return plan;
}
