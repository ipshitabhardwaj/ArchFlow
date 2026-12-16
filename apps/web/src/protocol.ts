import { z } from "zod";
import type { Snapshot, SimulationEvent } from "@archflow/contracts";
import type { Result, Simulation, Trace } from "@archflow/simulation-engine";
export type Info = ReturnType<Simulation["inspect"]>;
export type Gauges = ReturnType<Simulation["occupancy"]>;
export type Sample = {
  ms: number;
  generated: number;
  completed: number;
  dropped: number;
};
const header = {
  v: z.literal(1),
  session: z.string().min(1),
  id: z.int().positive(),
};
export const command = z.strictObject({
  ...header,
  kind: z.enum([
    "init",
    "run",
    "pause",
    "resume",
    "step",
    "cancel",
    "reset",
    "inspect",
    "summary",
    "traces",
    "dispose",
  ]),
  json: z.string().optional(),
  limit: z.int().min(0).max(256).optional(),
  offset: z.number().nonnegative().optional(),
  pace: z.number().min(0).max(2000).optional(),
});
export type Command = z.infer<typeof command>;
export type Action = Command["kind"];
const kinds = [
  "ready",
  "progress",
  "paused",
  "resumed",
  "stepped",
  "completed",
  "cancelled",
  "limited",
  "invalid",
  "summary",
  "traces",
  "error",
] as const;
export type Packet = {
  v: 1;
  session: string;
  id: number;
  kind: (typeof kinds)[number];
  info: Info;
  gauges: Gauges;
  events: SimulationEvent[];
  samples: Sample[];
  cpu: number;
  result?: Result;
  traces?: Trace[];
  error?: string;
};
const count = z.int().nonnegative();
const nullable = z.number().nullable();
const counters = {
  generated: count,
  completed: count,
  failed: count,
  cancelled: count,
  dropped: count,
};
const envelope = z.object({
  ...header,
  kind: z.enum(kinds),
  cpu: z.number().nonnegative(),
  info: z.object({
    state: z.enum([
      "ready",
      "running",
      "paused",
      "completed",
      "cancelled",
      "limited",
      "invalid",
    ]),
    reason: z
      .enum([
        "horizon",
        "cancelled",
        "maxEvents",
        "maxInFlight",
        "maxPending",
        "maxSamples",
        "invalidState",
      ])
      .nullable(),
    error: z.string().nullable(),
    processed: count,
    nowMs: z.number(),
    pending: count,
    peakPending: count,
    transit: count,
    global: z.object({ ...counters, inFlight: count }),
  }),
  gauges: z
    .array(
      z.object({
        id: z.string(),
        active: count,
        depth: count,
        capacity: count,
        rejections: count,
      }),
    )
    .max(255),
  events: z
    .array(
      z.object({
        kind: z.string(),
        requestId: count,
        atMs: z.number(),
        nodeId: z.string(),
        ordinal: count,
        sequence: count,
      }),
    )
    .max(64),
  samples: z
    .array(
      z.object({
        ms: z.number(),
        generated: count,
        completed: count,
        dropped: count,
      }),
    )
    .max(128),
  error: z.string().optional(),
  result: z
    .object({
      manifest: z.object({
        workload: z.object({ durationMs: count, warmupMs: count }),
      }),
      global: z.object({ ...counters, inFlight: count }),
      components: z
        .array(
          z.object({
            id: z.string(),
            utilization: nullable,
            meanDepth: nullable,
            rejections: count,
            capacity: count,
          }),
        )
        .max(255),
      observation: z.object({
        latency: z.object({
          meanMs: nullable,
          p50Ms: nullable,
          p95Ms: nullable,
          p99Ms: nullable,
          maxMs: nullable,
        }),
        throughput: nullable,
        dropRate: nullable,
      }),
      complete: z.boolean(),
    })
    .optional(),
  traces: z
    .array(
      z.object({
        id: count,
        arrivalMs: z.number(),
        latencyMs: nullable,
        outcome: z.enum(["inFlight", "completed", "dropped"]),
        intervals: z
          .array(
            z.object({
              kind: z.string(),
              nodeId: z.string(),
              startMs: z.number(),
              endMs: nullable,
            }),
          )
          .max(765),
      }),
    )
    .max(256)
    .optional(),
});
export function receive(
  raw: unknown,
  session: string,
  last: number,
): Packet | null {
  if (
    raw &&
    typeof raw === "object" &&
    "session" in raw &&
    raw.session !== session
  )
    return null;
  if (!envelope.safeParse(raw).success)
    throw Error("Malformed Worker response. Reset and retry.");
  const p = raw as Packet;
  if (
    ["completed", "limited", "invalid", "cancelled"].includes(p.kind) &&
    (p.kind !== p.info.state ||
      !p.info.reason ||
      p.result?.complete !== (p.kind === "completed"))
  )
    throw Error("Inconsistent Worker termination.");
  if (
    [
      "limited",
      "invalid",
      "completed",
      "cancelled",
      "paused",
      "stepped",
      "summary",
    ].includes(p.kind) &&
    !p.result
  )
    throw Error("Missing Worker summary.");
  return p.id > last ? p : null;
}
export type Phase =
  | "idle"
  | "validating"
  | "initializing"
  | "ready"
  | "running"
  | "paused"
  | "completed"
  | "cancelled"
  | "limited"
  | "invalid"
  | "failure";
export type RunData = {
  phase: Phase;
  manifest?: Snapshot;
  names?: Record<string, string>;
  limit?: number;
  offset?: number;
  packet?: Packet;
  result?: Result;
  traces: Trace[];
  samples: Sample[];
  events: SimulationEvent[];
  error?: string;
  wall?: number;
};
export const idle: RunData = {
  phase: "idle",
  traces: [],
  samples: [],
  events: [],
};
export function transition(prev: RunData, p: Packet, wall: number): RunData {
  const phase: Phase =
    p.kind === "stepped"
      ? "paused"
      : p.kind === "resumed"
        ? "running"
        : p.kind === "progress"
          ? p.info.state
          : p.kind === "error"
            ? "failure"
            : p.kind === "summary" || p.kind === "traces"
              ? prev.phase
              : p.kind;
  let samples = prev.samples.concat(p.samples);
  while (samples.length > 360)
    samples = samples.filter((_, i) => i % 2 === 0 || i === samples.length - 1);
  const next = { ...prev };
  if (phase === "running") {
    delete next.result;
    next.traces = [];
  }
  return {
    ...next,
    wall,
    phase,
    packet: p,
    samples,
    events: [...prev.events, ...p.events].slice(-240),
    traces: p.traces ?? next.traces,
    ...(p.error ? { error: p.error } : {}),
    ...(p.result ? { result: p.result } : {}),
  };
}
