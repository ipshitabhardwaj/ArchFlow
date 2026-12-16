import { distributedSchema } from "./distributed.js";
import { z } from "zod";

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
const serviceMs = z.number().min(0.001).max(3600000);
const capacity = z.int().min(1).max(4096);
const version = z.literal(1);

const stage = {
  id,
  queueCapacity: z.int().min(0).max(100000),
  service: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("fixed"), ms: serviceMs }),
    z.strictObject({ kind: z.literal("exponential"), meanMs: serviceMs }),
  ]),
};

const component = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("client"), id }),
  z.strictObject({ kind: z.literal("app"), ...stage, workers: capacity }),
  z.strictObject({ kind: z.literal("sql"), ...stage, connections: capacity }),
]);

export const architectureSchema = z.strictObject({
  version,
  nodes: z.array(component).min(2).max(256),
  edges: z
    .array(
      z.strictObject({
        kind: z.literal("request"),
        from: id,
        to: id,
        delayMs: z.number().min(0).max(3600000),
      }),
    )
    .max(255),
});

export const workloadSchema = z.strictObject({
  version,
  source: id,
  arrivals: z.enum(["constant", "poisson"]),
  ratePerSecond: z.number().min(0.001).max(100000),
  durationMs: z.int().min(1).max(86400000),
  warmupMs: z.int().min(0).max(86399999),
});

export const manifestSchema = z.strictObject({
  version,
  semantics: z.literal("serial-v1"),
  architecture: architectureSchema,
  workload: workloadSchema,
  seed: z.int().min(0).max(4294967295),
  limits: z.strictObject({
    maxEvents: z.int().min(1).max(50_000_000),
    maxInFlight: z.int().min(1).max(100_000),
    maxPending: z.int().min(1).max(100_001).optional(),
    maxSamples: z.int().min(1).max(1_000_000).optional(),
  }),
});

export type Architecture = z.infer<typeof architectureSchema>;
export type Workload = z.infer<typeof workloadSchema>;
export type Manifest = z.infer<typeof manifestSchema>;
export type Component = Architecture["nodes"][number];
export const schemas = {
  distributed: distributedSchema,
  architecture: architectureSchema,
  workload: workloadSchema,
  manifest: manifestSchema,
};
export function jsonSchema(name: keyof typeof schemas) {
  return z.toJSONSchema(schemas[name], { target: "draft-2020-12" });
}
