# Collaboration performance

**Environment**: Node v22.24.0, Linux VM, 4 vCPU, 3.9 GiB. API, collab service, PostgreSQL (pgserver) and all clients ran
on one host over loopback, so there is no network latency and clients compete for the same CPU. Raw data:
`perf/results.json`. Harness: `tests/perf/collab.perf.ts` (`pnpm test:perf -t "<name>"`, one measurement per call).
**These are single-host measurements, not production-scale claims.**

| Measurement                                            | Result                             |
| ------------------------------------------------------ | ---------------------------------- |
| Initial load, 9-component document                     | p50 40.6 ms, p95 51.4 ms           |
| Update propagation, 200 edits                          | p50 1.9 ms, p95 4.2 ms, max 9.9 ms |
| Reconnection, 20 trials                                | p50 63.6 ms, p95 92.1 ms           |
| Offline reconcile, 100 edits                           | 61.8 ms                            |
| Edit to durable (includes 100 ms debounce)             | p50 139.6 ms                       |
| API: list versions (61) / head version / list projects | p50 18.6 / 31.7 / 10.3 ms          |

Convergence with 5 concurrent edits per client:

| Clients | Join all | Converge |
| ------- | -------- | -------- |
| 2       | 103.9 ms | 59.2 ms  |
| 5       | 165.3 ms | 81.3 ms  |
| 10      | 255.3 ms | 137.3 ms |
| 20      | 549.8 ms | 252.6 ms |

CRDT growth: 5000 edits to one field stay near 3.2 KB. Add/delete churn costs about 31 bytes per cycle (tombstones are
inherent; order arrays no longer grow). Cleanup: 20 clients x 3 rounds left 0 connections; in-process heap +8.9 MiB, RSS
+36 MiB (upper bound, shared process). Simulation under an edit flood: p50 18.1 ms quiet vs 60.1 ms flood, identical
results (isolation holds; the slowdown is single-process contention). Not measured: UI-thread responsiveness, real
networks, DB EXPLAIN plans, multi-process deployments.
