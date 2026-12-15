import type { SimulationEvent } from "@archflow/contracts";
type Interval = {
  kind: "network" | "queue" | "service";
  nodeId: string;
  startMs: number;
  endMs: number | null;
};
export type Trace = {
  id: number;
  arrivalMs: number;
  visits: string[];
  intervals: Interval[];
  outcome: "completed" | "dropped" | "inFlight";
  latencyMs: number | null;
};

export class Traces {
  private data: Trace[] = [];
  private firstId = 0;
  constructor(
    readonly limit: number,
    readonly fromMs: number,
  ) {
    if (!Number.isInteger(limit) || limit < 0 || limit > 256)
      throw new RangeError("Trace limit must be 0..256");
  }
  snapshot(): Trace[] {
    return JSON.parse(JSON.stringify(this.data)) as Trace[];
  }
  record(e: SimulationEvent) {
    if (!this.limit || e.atMs < this.fromMs) return;
    const { requestId: id, atMs: now, nodeId } = e;
    if (e.kind === "arrived") {
      if (this.data.length >= this.limit) return;
      if (!this.firstId) this.firstId = id;
      this.data.push({
        id,
        arrivalMs: now,
        visits: [nodeId],
        intervals: [],
        outcome: "inFlight",
        latencyMs: null,
      });
      return;
    }
    const trace = this.data[id - this.firstId];
    if (!trace) return;
    const intervals = trace.intervals;
    switch (e.kind) {
      case "routed":
        intervals.push({
          kind: "network",
          nodeId: e.to,
          startMs: now,
          endMs: null,
        });
        break;
      case "delivered":
        intervals.at(-1)!.endMs = now;
        trace.visits.push(nodeId);
        break;
      case "queued":
        intervals.push({ kind: "queue", nodeId, startMs: now, endMs: null });
        break;
      case "started":
        if (intervals.at(-1)?.kind === "queue") intervals.at(-1)!.endMs = now;
        intervals.push({ kind: "service", nodeId, startMs: now, endMs: null });
        break;
      case "served":
        intervals.at(-1)!.endMs = now;
        break;
      case "completed":
      case "rejected":
        trace.outcome = e.kind === "completed" ? "completed" : "dropped";
        trace.latencyMs = now - trace.arrivalMs;
    }
  }
}
