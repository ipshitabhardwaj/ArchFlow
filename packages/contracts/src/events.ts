/** Only these entries participate in the scheduler heap. */
export type ScheduledEvent = Readonly<{
  atMs: number;
  sequence: number;
  requestId: number;
  nodeId: string;
  kind: "arrival" | "delivery" | "serviceCompleted";
}>;

export type Observation =
  | { kind: "arrived" | "delivered" | "completed" }
  | { kind: "routed"; to: string; delayMs: number }
  | { kind: "queued"; depth: number }
  | { kind: "started"; waitMs: number }
  | { kind: "served"; serviceMs: number }
  | { kind: "rejected"; reason: "queueFull" };

/** One scheduled event can emit multiple observations in ordinal order. */
export type SimulationEvent = Readonly<
  Omit<ScheduledEvent, "kind"> & { ordinal: number } & Observation
>;
export type StopReason =
  | "horizon"
  | "cancelled"
  | "maxEvents"
  | "maxInFlight"
  | "maxPending"
  | "maxSamples"
  | "invalidState";
export type ReplayIdentity = Readonly<{
  engineVersion: string;
  buildId: string;
  runtime: string;
  platform: string;
}>;
