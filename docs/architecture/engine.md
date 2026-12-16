# Headless engine 0.1.1

Pass plain data or a parsed snapshot. The constructor copies bounded own data properties into a JSON document for validation. Reject accessors, non-finite values, sparse arrays, serialization hooks and unexpected fields. The model and instance configuration are frozen. An ECMAScript private field owns mutable execution state. Hostile executable JS, including Proxy traps, requires separate isolation. External input should enter as size-limited JSON text.

`new Simulation(snapshot, limit, fromMs)` selects the first limit roots arriving at or after fromMs (default zero, inclusive, at most the horizon). For startup diagnostics omit the offset. For measurement diagnostics use snapshot.workload.warmupMs. No trace is collected for a pre-offset arrival even if it later completes in the interval. This targeted sample is biased toward early arrivals after its threshold. It cannot estimate rare-event incidence.

The ESM workspace package targets ES2022 with an empty ambient types list and no DOM library. Its only direct dependency is @archflow/contracts. Node file access, SHA-256, clocks and machine information live in scripts. Simulation jumps between virtual event timestamps. It does not emulate network traffic in real time.

```ts
import { parseManifest } from "@archflow/contracts";
import { Simulation, canonical } from "@archflow/simulation-engine";

export function simulate(json: string) {
  const model = parseManifest(json);
  const engine = new Simulation(model, 8);
  const result = engine.run();
  if (!result.complete) throw Error(result.error ?? String(result.reason));
  return { serialized: canonical(result), traces: engine.traces() };
}
```

## Boundaries

The constructor revalidates and freezes a copy. Give it a validated data-only snapshot. Never deserialize executable objects. A malformed document, hash collision, trace budget outside 0–256 or invalid batch size throws. Runtime faults instead yield incomplete diagnostics. Global settings never change mid-run.

| State     | Behavior                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ready     | Fresh heap and random streams. First step, positive safe-integer batch or run starts execution.                                                        |
| running   | Each step executes up to one pop. batch(n) stops after at most n. Both return inspection snapshots. run() finishes synchronously and returns a result. |
| paused    | pause() freezes a ready or running engine. Execution calls do no work until resume() changes it to running.                                            |
| completed | Only the horizon stop. Work can remain in flight.                                                                                                      |
| limited   | Resource ceiling. Inspect reason, next event and counts.                                                                                               |
| cancelled | cancel() at a nonterminal boundary preserves all state for diagnostics.                                                                                |
| invalid   | Internal invariant or timing error. Inspect error and discard this experiment.                                                                         |

Terminal states ignore execution and control requests except reset(). Reset from any state rebuilds streams, heap and statistics. No automatic yielding occurs. A worker must call batch(n), return to its message loop and handle cancellation between batches. A synchronous run cannot receive an interrupt from that loop.

inspect() returns small current diagnostics. observations() copies the last pop's ordered observations. Read it when processed has advanced. A failed preflight can clear that buffer. traces() returns a detached copy. result() includes exact sorted latency statistics and should be polled sparingly.

## Code map and storage

- [index.ts](../../packages/simulation-engine/src/index.ts) joins an ID-indexed live-root map and static route map to scheduling and observation. Each delivery transitions network → active, waiting or dropped. Each completion serves one live root and can start the FIFO head. Only active and waiting roots and those in transit remain in the live map. Check conservation after every pop.
- [scheduler.ts](../../packages/simulation-engine/src/scheduler.ts) owns the clock, insertion sequence and binary heap. Insertion and removal cost O(log P), peek O(1), storage O(P). P ≤ 100001. The heap holds at most one future source arrival. Quota preflight counts both downstream delivery and a newly started waiter.
- [station.ts](../../packages/simulation-engine/src/station.ts) holds active count, time integrals and a FIFO with an advancing head. Compaction when at least 64 stale IDs occupy at least half the array gives amortized O(1) removal. Live roots ≤ 100000. Queue arrays keep fewer than twice live waiting positions plus 64 per station after compaction.
- [random.ts](../../packages/simulation-engine/src/random.ts) keeps a word of mutable state per distinct stream. Node iteration order never chooses a stream.
- [metrics.ts](../../packages/simulation-engine/src/metrics.ts) keeps counters and up to a million exact latency values. Each summary makes and sorts a Float64Array copy in O(N log N) time and O(N) additional storage. No complete event log is retained.
- [trace.ts](../../packages/simulation-engine/src/trace.ts) retains first N root histories, at most 256 × 255 service visits with up to three intervals each. Open intervals have null endMs. A dropped trace reports elapsed time to rejection, excluded from successful latency. Traces never draw random numbers.

## Replay

canonical(result) recursively sorts object keys by JS string order, preserves arrays and serializes finite numbers with JSON.stringify. The manifest includes the architecture and workload versions, seed, limits and semantics. The result includes engine version, state, diagnostics and metrics. The Node adapter fingerprints its UTF-8 bytes with SHA-256 and separately records a digest of compiled package JS and lockfile, runtime and platform. No clock readings, machine data or trace choices enter the result hash. Replay requires equivalent normalized snapshots, the same build and runtime, and matching control boundaries for partial results. Runtime math libraries can produce different low bits. Replay demonstrates repeatability only. Statistical validity requires separate checks.

## Distributed engine

Import Distributed from @archflow/simulation-engine. Construct with a distributed-v2 graph or JSON. Call batch(n) for 1–100,000 scheduled dispatches, inspect() for detached progress, result() for full measurements and trace, run() to finish and cancel() to freeze the current state. Start a new instance to reset. The graph is parsed into private state. Results include version distributed-v2.0, the executed graph, counts and observation counters, component reports and ordered trace.

packages/simulation-engine/src/distributed.ts maps scheduler entries to bounded actions. models.ts owns routing and gauges. Reuses the v1 heap, virtual clock increment guard, Stream and exact nearest-rank latency collector. No v1 scheduling or result version changes.

apps/web/src/distributed.worker.ts handles init, resume, step, pause and cancel with protocol 2, per-session IDs and ordered messages. Fast turns yield after 2,048 pops, progress at most every 80 ms. Pause, step and terminal replies include summary and traces. GraphStudio.tsx rejects stale sessions and locks edits until stop. UI reset terminates the Worker. A paused or stopped experiment is a snapshot, with remaining work visible. No durable resume.
