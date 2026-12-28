# Scope and limitations

- A single traffic source and a serial acyclic chain only. No fork/join, retries, timeouts, failure injection, replication, caches, priorities, load balancing, asynchronous jobs, adaptive scaling or request cancellation. Queue rejection is the only unsuccessful root outcome.
- Slots describe capacity and timing. SQL locks, query plans, transactions, cache state, CPU contention and resource coupling are absent. Network links have no packet loss, bandwidth limit or response leg. This is a numerical model with explicit assumptions. No live endpoints are contacted.
- Only constant and Poisson input, fixed and exponential service. Zero rate and instantaneous service are rejected. Uniform, log-normal and empirical service are outside the v1 schema.
- Mulberry32 has finite precision and state. Its open uniform grid bounds exponential tails. Fixed timing still uses floating point. Positive increments lost to rounding stop the run. No exact cross-platform transcendental math promise.
- Exact sample retention bounds very long runs. A full sample buffer prevents further observed successes. Use smaller experiments within the documented quota. First-N traces favor startup. Open work is right-censored, which can bias latency downward, particularly in overload.
- The synchronous engine cannot handle concurrent messages mid-batch. Limits bound logical storage, not process RSS or CPU deadlines. Consumers must bound file size before reading and implement their own isolation and scheduling.
- These tests exercise selected steady states, deterministic fixtures and finite random cases. They cannot certify arbitrary workloads, real service behavior or production capacity. Phase 1.5 tested a self-contained Worker in Chrome and Edge. See [browser evidence](../audits/browser-compatibility.md) for reproduced numerical differences. Other browser engines, backend and distributed execution remain unverified.

## Distributed scope

Limits are 64 nodes, 128 edges, 8 children or backends per port, 8 retries, 100 workload segments, 10,000 entries or waiting slots per component, 4,096 servers per pool, 20,000 live roots, 50,000 outstanding operations, 10 million total operations, 100,000 pending actions, 50 million dispatches, one million retained latency samples and 10,000 trace events. The graph may set lower limits. Trace overflow increments omitted and continues. Other execution budgets stop the experiment. Cache records expire lazily. Memory scales with live calls, pending closures, station queues, cache keys, exact samples and retained traces.

Only supported ports and call-return joins are modeled. No deduplication, distributed transaction, physical network, synchronized replica state, runtime membership changes, fault scheduler or automatic conversion of serial projects. Model outputs require calibration before real-world interpretation. Browser persistence is local, bounded by storage policies and limited to one distributed draft. The advanced mode uses fast batches or manual stepping. Browser tests cover desktop Chrome only.

## Empirical validation

The first comparison with a real service (Phase 8, one reference service on one machine) did not reproduce the saturation point or the median latency under load, and the isolated timings needed to calibrate the model were not stable on that machine. Do not read simulated numbers as forecasts of a real deployment; use them to compare designs against each other. Details: `docs/validation/phase-8-report.md`.
