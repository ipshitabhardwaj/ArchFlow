# Phase 1 • Headless kernel review

## Audit and changes

The initial frozen installation and complete Phase 0 pipeline passed 41 tests. The serial graph and service distributions agreed with the parser and example. The evaluator still needed limits for pending entries and exact latency storage. The stop union omitted those limits and internal failure. Partial windows, per-request versus run cancellation and a completion starting a different root required clarification. [ADR 003](adr/003-kernel.md) records the decisions. The new limits are optional and the previous manifest still parses. TypeScript consumers using exhaustive StopReason switches must add the new cases.

## Repository and execution

| Area         | Source and purpose                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input        | [Contracts](../packages/contracts/src/index.ts), [strict schemas](../packages/contracts/src/schema.ts) and [events](../packages/contracts/src/events.ts) enforce the model boundary. [Generated schemas](../schemas/manifest.schema.json) cover structure.                                                                                                                                         |
| Kernel       | [Simulation and Run](../packages/simulation-engine/src/index.ts), [stable binary heap](../packages/simulation-engine/src/scheduler.ts), [seeded streams](../packages/simulation-engine/src/random.ts), [service station](../packages/simulation-engine/src/station.ts), [metrics](../packages/simulation-engine/src/metrics.ts) and [trace intervals](../packages/simulation-engine/src/trace.ts). |
| Verification | [Unit and generated cases](../tests), [analytical reference](../scripts/analytical.mjs), [replay and accounting](../scripts/headless.mjs), [demonstration](../scripts/demo.mjs), [benchmark harness](../benchmarks/run.mjs) and [CI](../.github/workflows/check.yml).                                                                                                                              |

The [public API and state transitions](architecture/engine.md) cover run, batch, step, pause, resume, cancel, reset and inspection. A synchronous call must return before another message can act. Only horizon termination is complete. Heap entries use virtual time and then insertion order. A queued starter receives its own request ID. Observations never schedule additional pops. The [semantics](simulation/semantics.md), [metric denominators](simulation/metrics.md) and [queue model](simulation/queueing.md) specify clock and measurement rules.

## Test results

| File               | Passed | Failed | Skipped |
| ------------------ | -----: | -----: | ------: |
| contracts.test.ts  |     41 |      0 |       0 |
| limits.test.ts     |      5 |      0 |       0 |
| scheduler.test.ts  |      4 |      0 |       0 |
| stations.test.ts   |     10 |      0 |       0 |
| boundary.test.ts   |      5 |      0 |       0 |
| runtime.test.ts    |     12 |      0 |       0 |
| properties.test.ts |      1 |      0 |       0 |
| Total              |     78 |      0 |       0 |

V8 on packages/simulation-engine/src only measured 343/351 statements, 216/226 branches, 63/63 functions and 314/319 lines. Reproduce after building with `corepack pnpm exec vitest run --coverage --coverage.include="packages/simulation-engine/src/**/*.ts"`. A single property test includes 150 serial models. The separate reference scheduler property includes 100 randomized interleavings. The exponential test uses 200000 samples, and the arrival check uses 1000 one-second bins.

A manual fixture initially read the stop clock of 51 ms for an enqueue at 50 ms. Assertions now check both timestamps independently. A generated three-slot case at 375/s exposed floating point utilization above one. Integrating complementary idle time corrected the denominator without clamping. Both regressions are tested. CPU profiling a 359262-event run found 324 sample hits in the observation emitter. Its implementation now constructs shared fields directly, avoiding redundant event copying. No speedup estimate is inferred from the profile.

## Analytical results and safety

See the [48-row expected versus observed table](simulation/comparison.md), [60 per-seed records](simulation/replicates.json) and [statistical protocol](simulation/validation.md). All accepted runs reached horizon. There were 63,195,250 pops, zero drops and maximum measured depth 107 of 100000. The largest residence error was 0.5860%. Worst absolute utilization error was approximately 0.0006833. The maximum Little residual was approximately 0.0059%. Each is within its respective 5% relative, 0.01 absolute or 3% relative tolerance.

The original additional four-worker experiment stopped after 2000000 pops, [retained separately](simulation/quota-stop.json). The revised cell halves both rates, maintaining offered load while reducing event and sample demand. The two Phase 0 scenarios and all tolerances remain unchanged. No partial trial enters an aggregate.

The D/D/1 case has six arrivals, three successes, one rejection and two unfinished requests. Starts occur at 0, 15, 30 and 45 ms. Queue area is 31 request-ms in 51 ms and utilization is 1. Tests also cover exact horizon ties, empty observations, invalid timestamps, overflow, reset and all quota stops. Stale completions and invariant exceptions terminate invalid runs. Some defensive branches are not directly triggered by public inputs.

## Reproduce from the repository root

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm check
node scripts/demo.mjs
node scripts/demo.mjs overload
node scripts/analytical.mjs
node benchmarks/run.mjs
```

The last two write new measurement files. The demos print full JSON, compare a traced run with untraced 137-event batches and verify stock balances. For seed 42 the SHA-256 digests of canonical results were

- Example `1a8c5399e48d44dbd381c60dfd7b1195f56a57ade0fbdd2ba171984d73a5378a`
- Overload `c49e20ffebb1c18c19bfc130c9336ad116ab3e83b82defb3667a33e79e9ec578`

Example result excerpt

```json
{
  "state": "completed",
  "reason": "horizon",
  "nowMs": 60000,
  "processed": 35639,
  "pending": 2,
  "global": {
    "generated": 7129,
    "completed": 7123,
    "dropped": 2,
    "failed": 0,
    "cancelled": 0,
    "inFlight": 4
  }
}
```

| Quantity                                         |                 Example |                      Overload |
| ------------------------------------------------ | ----------------------: | ----------------------------: |
| All roots = completed + dropped + unfinished     |     7129 = 7123 + 2 + 4 |     21526 = 9867 + 11635 + 24 |
| Window entering + generated = exits + unfinished | 5 + 5922 = 5923 + 0 + 4 | 28 + 17900 = 8203 + 9701 + 24 |
| Measured throughput/s                            |                  118.46 |                        164.06 |
| Success p50 / p95 / p99 ms                       |  31.16 / 88.29 / 120.93 |      140.39 / 194.46 / 218.35 |
| App utilization                                  |                  23.69% |                        71.62% |
| SQL utilization                                  |                  73.49% |                          100% |
| SQL mean queue depth                             |                   1.717 |                        19.247 |
| SQL mean queue wait ms                           |                   14.49 |                        117.32 |
| SQL rejections during measurement                |                       0 |                          9701 |

All measured overload rejections occur at the SQL station. The app admits every delivery in that window. Its added capacity alone would not increase the configured SQL slot count. Successful latency excludes rejected and censored roots. The two example drops occurred before measurement.

## Wall-clock benchmarks

Windows 11 Home Single Language 10.0.26300 x64, Intel Core i7-12650H, 16 logical CPUs, 15.71 GiB physical RAM with 3.25 GiB free at launch. Node 22.20.0, pnpm 10.28.2, TypeScript 5.9.3 and engine 0.1.0. All runs used seed 42. One warm-up, five measured trials each, 16 retained traces. See [raw durations, manifests and fingerprints](benchmarks/results.json) and [method](benchmarks/method.md).

| Workload   |  Events | Generated / completed |      Median ms (range) | Events/s | Max sampled process RSS MiB | Peak pending | Stop    |
| ---------- | ------: | --------------------: | ---------------------: | -------: | --------------------------: | -----------: | ------- |
| Example    |   35639 |           7129 / 7123 |    30.38 (27.20–61.50) |  1172957 |                       53.87 |           11 | horizon |
| Standard   |  142805 |         28567 / 28537 | 114.07 (106.85–125.12) |  1251962 |                       64.20 |           11 | horizon |
| Concurrent |  446250 |       150000 / 146250 | 580.20 (487.63–634.14) |   769133 |                      129.75 |         3752 | horizon |
| Saturated  |  301196 |         150000 / 1196 | 203.72 (197.18–220.49) |  1478454 |                      123.50 |            6 | horizon |
| Million    | 1199980 |       400000 / 399980 | 887.39 (860.55–942.72) |  1352264 |                      149.86 |           22 | horizon |

## Acceptance matrix

| Gate                                    | Local result | Evidence                                                 |
| --------------------------------------- | ------------ | -------------------------------------------------------- |
| Baseline and backward-compatible parser | Pass         | 41 unchanged tests and five limit cases                  |
| Headless build and schema drift         | Pass         | Both ESM packages and three generated schemas            |
| Stable scheduler and queue behavior     | Pass         | Reference heap property and hand timelines               |
| Clock, controls and quotas              | Pass         | Runtime and boundary suites                              |
| Replay and bounded tracing              | Pass         | Canonical demo hashes, reset and batch properties        |
| Metrics and conservation                | Pass         | Independent transition checks and stationary experiments |
| M/M/1, M/M/c, Little and D/D/1          | Pass         | 48 aggregate comparisons and deterministic fixtures      |
| Performance targets                     | Pass         | 142805 and 1199980 events, repeated local measurements   |
| Documentation and scope                 | Pass         | No frontend or server implementation                     |

No unresolved local kernel failure is known. Remote CI, cross-platform replay and an independent fresh-machine install were not verified. [Limitations](simulation/limitations.md) apply to every result. Phase 2 is outside this review.
