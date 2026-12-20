import {
  parseGraph,
  parseChaos,
  chaosSchema,
  parseManifest,
  type Graph,
  type Manifest,
} from "@archflow/contracts";
import { z } from "zod";
import type { Resilience } from "@archflow/simulation-engine";
export type Model = Manifest | Graph;
export const engines = { 1: "0.1.1", 2: "distributed-v2.1" };
export function frozen<T>(obj: T): T {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    for (const child of Object.values(obj)) frozen(child);
    Object.freeze(obj);
  }
  return obj;
}
export function model(input: unknown): Model {
  if (!input || typeof input !== "object")
    throw Error("Select a valid studio manifest.");
  const json = JSON.stringify(input);
  return "version" in input && input.version === 1
    ? (JSON.parse(JSON.stringify(parseManifest(json))) as Manifest)
    : parseGraph(json);
}
export function times(m: Model) {
  return m.version === 2
    ? { warm: m.workload.warmup, duration: m.workload.duration }
    : { warm: m.workload.warmupMs, duration: m.workload.durationMs };
}
const positive = z.number().nonnegative().max(1e12);
export const objectives = z.strictObject({
  p95: positive.optional(),
  p99: positive.optional(),
  throughput: positive.optional(),
  success: positive.max(1),
  rejection: positive.max(1).optional(),
  timeouts: positive.max(1).optional(),
  job: positive.optional(),
});
export const prices = z.strictObject({
  instance: positive,
  slot: positive,
  sql: positive,
  worker: positive,
  key: positive,
});
export const limits = {
  points: 24,
  runs: 96,
  seeds: 30,
  events: 512,
  samples: 128,
  records: 100,
  bytes: 64 * 1024 * 1024,
};
export const setup = z.strictObject({
  chaos: chaosSchema.optional(),
  name: z.string().trim().min(1).max(90),
  project: z.string().trim().min(1).max(60),
  seeds: z.array(z.int().min(0).max(4294967295)).min(1).max(limits.seeds),
  interval: z.number().min(0.001).max(86400000),
  slo: objectives,
  cost: prices.nullable(),
});
export type Options = z.infer<typeof setup>;
export const defaults: Options = {
  project: "Workspace",
  name: "Baseline",
  seeds: [42, 43, 44],
  interval: 250,
  slo: { success: 0.95, p95: 150 },
  cost: null,
};
export type Point = { axis: string; value: number };
export type Spec = Options & {
  version: 1;
  manifest: Model;
  engine: string;
  axes: Point[];
};
export function snapshot(
  input: unknown,
  options: Options,
  axes: Point[] = [],
): Spec {
  const o = setup.parse(options);
  if (new Set(o.seeds).size !== o.seeds.length)
    throw Error("Seeds must be distinct");
  const m = model(input);
  if (o.chaos) {
    if (m.version !== 2) throw Error("Chaos requires a distributed graph");
    o.chaos = parseChaos(m, o.chaos);
  }
  if (m.version === 1 && (o.slo.job != null || o.slo.timeouts != null))
    throw Error("Serial runs do not model jobs or timeouts");
  const tags = z
    .array(z.strictObject({ axis: z.string().max(90), value: z.number() }))
    .max(2)
    .parse(axes);
  return frozen({
    ...o,
    version: 1 as const,
    manifest: m,
    engine: o.chaos ? "chaos-v1" : engines[m.version],
    axes: tags,
  });
}
export function decodeSpec(input: unknown) {
  const raw = setup
    .extend({
      version: z.literal(1),
      engine: z.string(),
      manifest: z.unknown(),
      axes: z.array(z.strictObject({ axis: z.string(), value: z.number() })),
    })
    .parse(input);
  const { version, engine, manifest, axes, ...o } = raw;
  const s = snapshot(manifest, o, axes);
  if (version !== s.version || engine !== s.engine)
    throw Error("Unsupported engine version");
  return s;
}
export async function hash(data: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(h), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export type Status =
  | "queued"
  | "running"
  | "completed"
  | "limited"
  | "failed"
  | "cancelled";
export type Row = {
  at: number;
  root: number;
  op: number;
  parent: number;
  attempt: number;
  node: string;
  event: string;
};
export type Sample = {
  at: number;
  generated: number;
  completed: number;
  rejected: number;
  timeouts: number;
  retries: number;
  jobs: number;
  active: number;
  stations: {
    id: string;
    busy: number;
    depth: number;
    util: number | null;
    keys: number;
    mode: string;
  }[];
};
export type Station = {
  id: string;
  kind: string;
  slots: number;
  active: number;
  depth: number;
  util: number | null;
  mean: number | null;
  wait: number | null;
  admitted: number;
  full: number;
  metrics: Record<string, number>;
};
export const labels = {
  offered: "Offered /s",
  throughput: "Success /s",
  mean: "Mean ms",
  p50: "P50 ms",
  p95: "P95 ms",
  p99: "P99 ms",
  success: "Success fraction",
  rejection: "Rejected fraction",
  failure: "Failure fraction",
  timeouts: "Timeout fraction",
  retry: "Attempts / root",
  hit: "Hit ratio",
  origin: "Origin calls",
  background: "Jobs /s",
  job: "Mean job ms",
  backlog: "Jobs outstanding",
  flight: "Censored roots",
  busy: "Max utilization",
  depth: "Max mean queue",
  wait: "Max wait mean ms",
  cost: "Modeled cost",
  availability: "Time meeting service criteria",
  violation: "Breach ms",
  degraded: "Degraded service ms",
  recovery: "Sustained recovery delay ms",
  disruption: "Success /s during disruption",
  loss: "Unsuccessful exits during disruption",
  queuePeak: "Peak total waiting",
  jobPeak: "Peak outstanding jobs",
  diverted: "Healthy routes with exclusions",
  exposed: "Routes to unavailable backends",
  scaledCost: "Scaled pool cost",
  changes: "Scaling decisions",
  saturation: "Scaled pool saturated ms",
  redelivery: "Redeliveries",
  calls: "Physical operations / root",
};
export type Key = keyof typeof labels;
export type Values = Record<Key, number | null>;
export type Rep = {
  resilience?: Resilience;
  seed: number;
  status: Status;
  reason: string;
  identity: string;
  metrics: Values;
  stations: Station[];
  series: Sample[];
  trace: Row[];
  events: number;
  cut: boolean;
  omitted: number;
};
export type Trial = {
  id: string;
  projectId: string;
  created: string;
  spec: Spec;
  status: Status;
  reps: Rep[];
  error: string;
};
export function trial(spec: Spec): Trial {
  return {
    id: crypto.randomUUID(),
    projectId: spec.project,
    created: new Date().toISOString(),
    spec,
    status: "queued",
    reps: [],
    error: "",
  };
}
export function optionsOf(s: Spec): Options {
  return setup.parse({
    ...(s.chaos ? { chaos: s.chaos } : {}),
    name: s.name,
    project: s.project,
    seeds: s.seeds,
    interval: s.interval,
    slo: s.slo,
    cost: s.cost,
  });
}
