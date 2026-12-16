import { z } from "zod";
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/);
const ms = z.number().min(0).max(3600000);
const pos = ms.min(0.001);
const probability = z.number().min(0).max(1);
const service = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("fixed"), ms }),
  z.strictObject({ kind: z.literal("exponential"), meanMs: pos }),
]);
const slots = z.int().min(1).max(4096),
  queue = z.int().min(0).max(10000);
const pool = { id, slots, waiting: queue, service };
const policy = z.enum([
  "roundRobin",
  "weighted",
  "random",
  "leastActive",
  "hash",
]);
export const graphNode = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("source"), id }),
  z.strictObject({ kind: z.literal("app"), ...pool }),
  z.strictObject({
    kind: z.literal("external"),
    ...pool,
    failure: probability,
  }),
  z.strictObject({ kind: z.literal("sql"), ...pool, write: service }),
  z.strictObject({
    kind: z.literal("worker"),
    id,
    slots,
    service,
    failure: probability,
  }),
  z.strictObject({
    kind: z.literal("queue"),
    id,
    capacity: queue,
    retries: z.int().min(0).max(8),
  }),
  z.strictObject({ kind: z.literal("balance"), id, policy }),
  z.strictObject({ kind: z.literal("replicas"), id, policy }),
  z.strictObject({
    kind: z.literal("fan"),
    id,
    join: z.enum(["all", "first"]),
  }),
  z.strictObject({
    kind: z.literal("cache"),
    id,
    capacity: z.int().min(1).max(10000),
    ttl: pos,
    hit: ms,
    miss: ms,
    coalesce: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("bucket"),
    id,
    burst: slots,
    refill: z.number().min(0.001).max(100000),
    cost: slots,
  }),
  z.strictObject({
    kind: z.literal("breaker"),
    id,
    threshold: slots,
    cooldown: pos,
    probes: slots,
  }),
]);
export const port = z.enum([
  "next",
  "backend",
  "read",
  "write",
  "origin",
  "branch",
  "job",
]);
const edge = z.strictObject({
  from: id,
  to: id,
  port,
  input: z.enum(["call", "consume"]),
  delay: ms,
  weight: z.int().min(1).max(100),
});
const rate = z.number().min(0.001).max(100000);
export const distributedSchema = z.strictObject({
  version: z.literal(2),
  semantics: z.literal("distributed-v2"),
  seed: z.int().min(0).max(4294967295),
  nodes: z.array(graphNode).max(64),
  edges: z.array(edge).max(128),
  workload: z.strictObject({
    duration: z.int().min(1).max(86400000),
    warmup: z.int().min(0).max(86399999),
    keys: z.int().min(1).max(1000000),
    skew: z.number().min(1).max(10),
    writes: probability,
    segments: z
      .array(
        z.strictObject({
          at: ms.max(86400000),
          kind: z.enum(["constant", "poisson", "burst", "ramp"]),
          rate,
          end: rate,
          count: z.int().min(1).max(100000),
        }),
      )
      .min(1)
      .max(100),
  }),
  retry: z.strictObject({
    deadline: ms,
    timeout: ms,
    retries: z.int().min(0).max(8),
    base: ms,
    cap: ms,
    jitter: probability,
    on: z.array(z.enum(["timeout", "rejected", "failure", "open"])).max(4),
  }),
  limits: z.strictObject({
    events: z.int().min(1).max(50000000),
    pending: z.int().min(1).max(100000),
    operations: z.int().min(1).max(10000000),
    live: z.int().min(1).max(20000),
    samples: z.int().min(1).max(1000000),
    traces: z.int().min(0).max(10000),
  }),
});
export type Graph = z.infer<typeof distributedSchema>;
export type GraphNode = Graph["nodes"][number];
export type Link = Graph["edges"][number];
export function parseGraph(input: unknown) {
  if (typeof input === "string") {
    if (
      input.length > 262144 ||
      new TextEncoder().encode(input).length > 262144
    )
      throw Error("Graph exceeds 256 KiB");
    input = JSON.parse(input);
  }
  const g = distributedSchema.parse(input),
    w = g.workload;
  if (
    w.warmup >= w.duration ||
    w.segments[0]!.at !== 0 ||
    w.segments.some(
      (s, i) => s.at >= w.duration || (i > 0 && s.at <= w.segments[i - 1]!.at),
    )
  )
    throw Error(
      "Check warm-up and segment start times (strictly increasing from zero)",
    );
  const nodes = new Map(g.nodes.map((n) => [n.id, n]));
  if (nodes.size !== g.nodes.length) throw Error("Duplicate node ID");
  const sources = g.nodes.filter((n) => n.kind === "source");
  if (sources.length !== 1) throw Error("Expected one source");
  for (const e of g.edges) {
    const a = nodes.get(e.from),
      b = nodes.get(e.to);
    if (!a || !b || b.kind === "source")
      throw Error("Invalid endpoint " + e.to);
    if (
      (e.port === "job") !== (b.kind === "worker") ||
      e.input !== (e.port === "job" ? "consume" : "call")
    )
      throw Error("Wrong input at " + b.id);
    if (a.kind === "replicas" && b.kind !== "sql")
      throw Error("Replicas require SQL destinations");
    if (e.weight !== 1 && (!("policy" in a) || a.policy !== "weighted"))
      throw Error("Weights require weighted routing");
  }
  const seen = new Set<string>(),
    path = new Set<string>();
  function visit(id: string) {
    if (path.has(id)) throw Error("Cycle at " + id);
    if (seen.has(id)) return;
    seen.add(id);
    path.add(id);
    const n = nodes.get(id)!,
      out = g.edges.filter((e) => e.from === id);
    const need = (p: string, min = 1, max = 1) => {
      const k = out.filter((e) => e.port === p).length;
      if (k < min || k > max)
        throw Error(id + " needs " + min + "–" + max + " " + p + " links");
      return k;
    };
    if (n.kind === "bucket" && n.cost > n.burst)
      throw Error("Token cost exceeds burst");
    if (n.kind === "worker" && g.edges.filter((e) => e.to === id).length !== 1)
      throw Error("Worker needs exactly one producer queue");
    const count =
      n.kind === "worker"
        ? 0
        : n.kind === "replicas"
          ? need("read", 1, 8) + need("write")
          : n.kind === "balance"
            ? need("backend", 1, 8)
            : n.kind === "fan"
              ? need("branch", 2, 8)
              : n.kind === "cache"
                ? need("origin")
                : n.kind === "queue"
                  ? need("job")
                  : need(
                      "next",
                      ["source", "breaker", "bucket"].includes(n.kind) ? 1 : 0,
                    );
    if (
      count !== out.length ||
      new Set(out.map((e) => e.port + ":" + e.to)).size !== count
    )
      throw Error("Invalid or duplicate output at " + id);
    for (const e of out) {
      if (e.port === "job" && e.delay)
        throw Error("Job dispatch is local. Use zero delay");
      visit(e.to);
    }
    path.delete(id);
  }
  visit(sources[0]!.id);
  for (const n of g.nodes)
    if (!seen.has(n.id)) throw Error("Unreachable " + n.id);
  return g;
}
