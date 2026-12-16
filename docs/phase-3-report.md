# Phase 3 engineering review

## Scope and verdict

Pass for the documented distributed-v2 models and local desktop Chrome. This milestone adds bounded call graphs, capacity, resilience and job execution to the existing studio. No open critical or high-severity defect identified in that scope. No production prediction or deployment claim. No Phase 4 changes.

## Audit and compatibility

Inspected the contracts, application, engine, previous reviews, semantics, benchmark and browser evidence. Reviewed source paths, generated artifacts, staged diff and secret indicators. Created local Phase 2 commit 2bc85921adff9168c26986522cac03839e57d716 (40 files). No remote push. New changes remain in the working tree. Baseline frozen install and check passed with 114 tests including the 1,200-case differential test and 48 original checks. The first isolated Chrome navigation hit ERR_NETWORK_CHANGED and timed out. The unchanged rerun passed all 20 checks. Historical replay and tandem had separate scripts writing archived paths. Reran those and benchmark fixtures with isolated outputs under coverage/p3base, then added non-writing --check modes for both analytical scripts to the main gate. The earlier measurements remain intact.

Serial projects continue through version 1 and the original Simulation. They never opt into new arrival, routing or stop rules. Open Distributed to use the graph editor. Return to Serial studio for v1 imports. No automatic conversion. [Graph contracts](../packages/contracts/src/distributed.ts), [generated JSON Schema](../schemas/distributed.schema.json) and [schema notes](architecture/schema.md) describe ports, configuration and cross-field checks. The root schema generator now includes distributed. Old schemas are unchanged.

## Architecture and model semantics

[Distributed](../packages/simulation-engine/src/distributed.ts) reuses the serial heap, time guard, PRNG and exact latency collector. [Routing and gauges](../packages/simulation-engine/src/models.ts) handle ring lookup, per-target reservations, slot integrals and ordered waiting maps. There are no presentation dependencies. [GraphStudio](../apps/web/src/GraphStudio.tsx) shares the existing React Flow workbench and controls. [Worker](../apps/web/src/distributed.worker.ts) runs v2 in batches of 2,048 with real yields. Progress, pause, step, cancel, reset, session protection, earlier-run labels, draft storage and typed connections are local. [Engine API](architecture/engine.md) and [semantics](simulation/semantics.md) specify ordering, stream separation, traces and terminal state.

A root starts one or more attempts. Each operation carries root, attempt, operation and parent IDs. Forks dispatch children and resolve once. Queue admission acknowledges the client independently of worker completion. Attempts that expire can leave physical work in progress. A logical deadline prevents any later attempt. Terminal outcomes are mutually exclusive. Outstanding work is retained at stop. For example in Notifications, 2,000 publications = 367 accepted + 1,633 refused. Accepted = 324 acknowledged + 1 dead + 42 outstanding. In Retry overload only 2 of 2,000 logical requests succeeded despite 498 downstream service successes. See [stock equations and denominators](simulation/metrics.md).

- [Service and workload models](simulation/component-models.md) cover finite application instances, SQL classes, primary/read routing, external dependencies, constant, Poisson, burst and ramp segments.
- [Routing](simulation/routing.md) covers all five policies, reservations, deterministic forks and all or first-success joins.
- [Cache](simulation/cache.md) covers keyed state, coalescing, LRU, TTL and invalidation.
- [Job processing](simulation/async-processing.md) covers FIFO, retries and dead letters.
- [Resilience](simulation/resilience.md) covers deadline races, jitter, rate limits, pressure, probes and recovery.

## Experiments

All 14 [presets](../packages/contracts/src/scenarios.ts) use seed 42 and ran to the 5,000 ms horizon with zero warm-up. Root counts include unfinished work. Means cover successful exits only. The [raw report](distributed/experiments.json) includes exact inputs, all components, statuses, samples and benchmark trials.

| Scenario        | Roots | Attempts | Success | Rejected | Failed | Timeout | Live roots | Mean success ms |
| --------------- | ----: | -------: | ------: | -------: | -----: | ------: | ---------: | --------------: |
| Single instance |  2000 |     2000 |    1248 |      734 |      0 |       0 |         18 |           69.89 |
| Scaled pool     |  2000 |     2000 |    1997 |        0 |      0 |       0 |          3 |               8 |
| Direct reads    |  2000 |     2000 |     832 |     1150 |      0 |       0 |         18 |          105.34 |
| Cached reads    |  2000 |     2000 |    1997 |        0 |      0 |       0 |          3 |           10.07 |
| Cold misses     |   100 |      100 |     100 |        0 |      0 |       0 |          0 |             308 |
| Shared misses   |   100 |      100 |     100 |        0 |      0 |       0 |          0 |              14 |
| Notifications   |  2000 |     2000 |     367 |     1633 |      0 |       0 |          0 |               0 |
| No retry        |  2000 |     2000 |       2 |     1400 |      0 |     596 |          2 |              20 |
| Retry overload  |  2000 |     5985 |       2 |     1967 |      0 |      23 |          8 |              20 |
| Burst gate      |   100 |      100 |      10 |       90 |      0 |       0 |          0 |              24 |
| Breaker         |  2000 |     2000 |       0 |     1970 |     30 |       0 |          0 |               — |
| Parallel        |  2000 |     2000 |     475 |     1498 |      0 |       0 |         27 |          121.88 |
| Commerce        |  2000 |     2000 |     320 |     1655 |      0 |       0 |         25 |           65.89 |
| Read replicas   |  2000 |     2000 |    1897 |       83 |      0 |       0 |         20 |           47.83 |

Cached reads had 1,230 hits, 770 misses, 73 shared misses, 697 origin fetches and 639 evictions. The cold burst reduced origin fetches from 100 to 1 with 99 shared misses. The saturated retry example increased downstream rejections from 1,400 to 5,385 with no added logical successes. The failing breaker forwarded 30, blocked 1,970 and saw 23 failed probes. Commerce forks to cache/SQL and an asynchronous queue. Either branch can succeed despite the other failing. This is not atomic order processing.

## Verification

The [predeclared checks](simulation/distributed-validation.md) retain the earlier tolerances. The original 60 serial replications and 40 tandem replications supplied 48 and 44 checks respectively. Historical replay compares 66 archived digests with the original engine version normalization. The new finite tests use hand-calculated expectations, with no steady-state claim about feedback systems.

| Reference                                                             | Expected                    | Measured               |
| --------------------------------------------------------------------- | --------------------------- | ---------------------- |
| Two stations, two slots plus one waiting each, 100 simultaneous calls | 6 successes                 | 6                      |
| Two-way round robin in Scaled pool                                    | 1000 each                   | 1000 each              |
| 3:1 weighted, 10000 calls                                             | 7500 first                  | 7500                   |
| Uniform routing, seeds 1–3, 10000 each                                | 50% ±3 percentage points    | 50.35%, 49.22%, 48.94% |
| Empty-time burst into ten-token bucket                                | 10 admitted                 | 10                     |
| 8 ms and 14 ms isolated fork                                          | all 14 ms, first 8 ms       | 14 ms, 8 ms            |
| Timeout 8 ms and backoff 2 then 4                                     | starts 0, 10, 22 ms         | 0, 10, 22 ms           |
| Failed batch with 42 admissions and two retries                       | 84 redeliveries and 42 dead | 84 and 42              |
| One-key 100-read cold burst                                           | 100 or 1 fetch              | 100 or 1               |

Adding a third hash target moved 164 of 500 distinct keys (32.8%), all to the added target. The set uses seed 1 and a 100,000-key uniform domain.

[Independent tests](../tests/distributed-reference.test.ts) execute 400 cases each for finite round robin, LRU/TTL, retry, FIFO jobs and forks. Generator seeds 311–315 and experiment seeds 0–399 in each family. They use independent recurrences and list state. They do not serve as an oracle for arbitrary combined graphs. The [stage tests](../tests/distributed.test.ts) and [safety tests](../tests/distributed-safety.test.ts) cover simultaneous events, invalid topology, zero duration, malformed budgets, reset via fresh construction, cancellation, replay, limits, half-open recovery, key stream isolation and measurement stocks. Six [isolated mutations](distributed/mutations.json) were detected by assertions. No production file is mutated.

### Corrections during verification

- Immediate client acknowledgements initially lacked latency. Added measured success sampling and a zero-ms regression.
- Cache expiration must also precede fill eviction. After adding that check, generator 312, seed 25 produced 3 hits and 37 misses in both models but 33 evictions in the reference versus zero in the engine. Minimized to keys 10 then 8 at 0 and 10 ms, capacity one, origin 1 ms, TTL 10 ms. The first fill expires exactly at the next fill at 11 ms. Corrected the reference to purge on insertion. Added an exact two-read regression and reran all cases.
- The initial FIFO test retained only five of 42 acknowledgements. Increased the test trace limit and required zero omissions and every acknowledgement in order.
- Fixed full-height dock tabs, inspector unit wrapping and spurious stale results caused by property order. Added browser checks on panel extent and result freshness. Fixed a nonunique mutation anchor and used Vitest's path filter after a shell wildcard matched no files.

## Performance

Node v22.20.0, Windows 11 Home Single Language, i7-12650H, 16,868,974,592 bytes RAM. [Benchmark](../benchmarks/distributed.mjs) runs one warm-up then three trials per fixture. Times include initialization, execution and result construction. Root speed measures generated logical requests per wall second. Sampled RSS includes other live process memory and allocator retention. It is not a continuous peak. Cache usage is retained key count, without a per-object byte estimate.

| Workload   |  Events | Median ms | Range ms         | Events/s | Roots/s | Amplification | Peak pending | Cache entries | Largest sampled RSS MiB | Stop       |
| ---------- | ------: | --------: | ---------------- | -------: | ------: | ------------: | -----------: | ------------: | ----------------------: | ---------- |
| Commerce   | 1406363 |   9544.73 | 9194.80–13657.56 |   147345 |   16763 |             1 |           19 |            48 |                  143.53 | horizon    |
| Retry fork |   15326 |     86.49 | 86.39–107.45     |   177205 |    3862 |         8.985 |           23 |             0 |                  145.76 | operations |
| Cached     |    7391 |     43.45 | 40.95–49.10      |   170093 |   46027 |             1 |            5 |            50 |                  143.15 | horizon    |

The retry fork stopped at 12,000 operations. The [serial baseline rerun](distributed/serial-baseline.json) measured 2,633.88 ms median for 1,199,980 events, slower than the earlier audit's 1,057.44 ms even before distributed implementation. Concurrent verification and host load confound timing. Scheduler and serial model logic are unchanged. The v2 action count differs from serial heap events. Compare only like workloads and environments.

The [post-change serial trial](distributed/serial-post.json) repeated the same five scenarios. Median ms before and after were 98.50 / 122.36 for example, 919.08 / 358.74 for standard, 2451.96 / 1542.54 for concurrent, 559.75 / 414.91 for saturated and 2633.88 / 2448.82 for million. Example ranges overlapped (92.91–216.10 and 81.03–286.02 ms). No uniform regression or speedup can be inferred. Browser serial large execution took 11.11 s during concurrent verification versus the Phase 2 archived 3.59 s. The same 1,440,051 events and result were produced. No serial algorithm changed. Worker JS grew from 87.25 to 89.09 kB and timing includes cooperative timer delay and system scheduling. This run does not isolate the source of the difference. The [unchanged browser baseline from this audit](distributed/browser-baseline.json) already took 11.84 s, including 7.41 s advancing events, compared with 11.11 s including 7.14 s after implementation. Maximum heartbeat gaps were 62.8 and 59.5 ms respectively. The larger change from the archived timing therefore predates these edits. Reproduction under fixed host load is appropriate before setting latency targets.

## Browser evidence

[Production suite](../scripts/distributed-browser.mjs) in installed Chrome 159.0.8154.59 exercised the module Worker. All 13 [export comparisons](distributed/browser.json) matched Node exactly in this sample, including weighted editing, the operation stop, repeated execution and a newly connected graph. The runner checks object keys, discrete counts and floating differences up to 1e-9 × max(1, |reference|). Cross-runtime bit identity is not guaranteed. Configuration tests cover unconnected components, undo, project reload and JSON round trip. Serial checks exercise the v1 project separately.

The scaled run reached ready at 242.8 ms and delivered the terminal packet at 428.3 ms from Worker construction. Replay took 376.6 ms. Commerce reached ready at 202.8 ms and terminal at 459.1 ms. In the longer Commerce control test the browser processed 100 ten-ms heartbeat ticks with maximum gap 80.2 ms. It received nine progress messages in about 1.04 s after readiness, including pause and resume. Cancel took 19.8 ms from send to receipt. The largest packet in this control test had 105,050 JSON characters. The metric named maxBytes in this particular harness counts UTF-16 code units, a size proxy only. Browser timing includes test instrumentation and concurrent host workload. No frame-rate or worst-case claim. Main JS about 523 kB minified triggered a Vite chunk warning. React Flow's client directive and pnpm's ignored esbuild script also produced nonfatal warnings.

Captured and inspected the distributed layout. [Routing](distributed/routing.png), [cache](distributed/cache.png), [jobs](distributed/jobs.png), [retry](distributed/trace8.png), [breaker](distributed/trace10.png), [parallel](distributed/trace11.png) and [commerce](distributed/commerce.png) use actual engine data. The commerce capture collapses side panels for graph space.

## Commands and evidence

Run from the repository root in PowerShell. Node v22.20.0 and pnpm 10.28.2. Use installed Chrome and leave loopback 5192 and 4182 free. These scripts regenerate Phase 3 evidence. The serial browser script now writes [fresh results](distributed/serial/verification.json) separately from the Phase 2 archive.

```powershell
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm check
node scripts/distributed-browser.mjs
node scripts/studio.mjs
node scripts/distributed-mutations.mjs
node benchmarks/distributed.mjs
git diff --check
```

Final checks above returned 0. Vitest ran 142 tests in 14 files (114 original plus 28 new), no failures or skips. All 20 legacy browser workflow groups passed, including 11 comparisons. The balanced serial case differed by at most 2.91e-11 as in Phase 2. The remaining ten matched exactly. Both browser scripts captured zero page errors. The mutation runner returned 0 after each of six isolated defective trials returned 1 with a test failure. No new line coverage percentage was measured.

Use `corepack.cmd pnpm dev` and open http://127.0.0.1:5173/?distributed. For a production preview run `corepack.cmd pnpm build` then `corepack.cmd pnpm preview` at http://127.0.0.1:4173/?distributed. Click a node to edit and connect, choose Experiment for workload, retry and resource controls, then Run. Use Stations to inspect counters and Trace to filter by root. Export Project before replacing the current local draft.

For the initial historical checks the original scripts wrote fixed relative paths. To reproduce without touching archived evidence, copy examples, docs/simulation, docs/benchmarks, both compiled package dist trees, pnpm-lock.yaml and apps/web/dist with relative paths preserved beneath coverage/p3base. Create its docs/audits/data directory. From that directory run:

```powershell
node ../../scripts/tandem.mjs
node ../../scripts/replay-audit.mjs
node ../../benchmarks/run.mjs --audit
node --expose-gc ../../benchmarks/stress.mjs
node ../../benchmarks/profile.mjs
```

## Boundaries

[Limits](simulation/limitations.md) include finite buffers, exact sample storage, pending timers, operations, materialized cache records and bounded prefix traces. Retry can duplicate non-idempotent downstream work. Timed-out and unneeded calls continue. A budget stop may leave an incomplete dispatch and cannot be resumed. The trace view uses ordered nested operations, no complete history or representative sampling. Current cache measurement is entries, not allocated heap bytes. The advanced workspace holds one local draft with its own version, not a cloud project history. No mobile, Firefox, WebKit or remote CI verification. No topology cycles, live backend changes, production SQL internals, partitions, chaos schedules, backend, multiplayer or AI.

## Acceptance matrix

| Criterion                                           | Verdict                           | Evidence                                                                                    |
| --------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------- |
| Serial semantics and archived evidence              | Pass                              | Original fixtures, normalized replay, serial browser suite, unchanged schemas               |
| Contracts, deterministic routing and illegal graphs | Pass                              | Strict graph parsing, cycle and port tests, generation checks                               |
| Root, attempt, child, queue and job accounting      | Pass within documented stop model | Stock equations, per-batch assertions, finite FIFO timelines                                |
| Balancing, cache and SQL                            | Pass                              | Five routing policies, LRU and TTL oracle, replica classes, stampede comparisons            |
| Async, deadlines, retries, pressure and breaker     | Pass                              | Separate job stock, timers, probes, token equality and mutation checks                      |
| Parallelism                                         | Pass                              | All and first-success tests with failures and simultaneous events                           |
| Studio and browser equivalence                      | Pass in Chrome                    | Production module Worker, exact distributed comparisons, editor round trip and cancellation |
| Independent validation and resource limits          | Pass                              | Two generations of differential tests, analytical checks, limited fork                      |
| Performance                                         | Measured                          | Raw trials and browser timings with load caveats                                            |
| Open severe defects                                 | None identified                   | Bounded to documented models and verification coverage                                      |
