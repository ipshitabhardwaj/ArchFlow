import type { Manifest } from "@archflow/contracts";
export function fixture(
  durationMs = 51,
  ms = 15,
  workers = 1,
  queueCapacity = 1,
  delayMs = 0,
): Manifest {
  return {
    version: 1,
    semantics: "serial-v1",
    architecture: {
      version: 1,
      nodes: [
        { id: "source", kind: "client" },
        {
          id: "stage",
          kind: "app",
          service: { kind: "fixed", ms },
          workers,
          queueCapacity,
        },
      ],
      edges: [{ kind: "request", from: "source", to: "stage", delayMs }],
    },
    workload: {
      version: 1,
      source: "source",
      arrivals: "constant",
      ratePerSecond: 100,
      durationMs,
      warmupMs: 0,
    },
    seed: 42,
    limits: { maxEvents: 500000, maxInFlight: 100000 },
  };
}
