# ArchFlow Phase 4 engineering report

16 December 2026 · Local review boundary

## Verdict

Pass within the tested local desktop Chrome and Node scope. Phase 4 adds immutable serial and distributed experiments, bounded execution, comparisons, cost trade-offs, capacity tests, operational evidence and exports. No unresolved high or critical distributed correctness defect was identified. Production performance and failure forecasts remain outside the model.

## Checkpoint and baseline

Reviewed the prior plans, audits, reports, contracts and local changes. Committed the Phase 3 checkpoint locally as be739927467316add020f95ff313a04fccf09c65. No push. The [baseline directory](experiments/evidence/base/) isolates rerun measurements from prior publications. The first check picked up nine newly added audit tests while running. All 142 prior tests passed, six new cases passed and three new cases failed, giving exit 1. This was not a cleanly isolated full baseline pass. The original demos, 48 queue and 44 tandem checks, 66 historical matches and browser and benchmark scripts were also run separately. The previous verification was repeated after correction. The mutation rerun detected ten serial changes including one requiring the extra regression suite, and six distributed changes. Raw [serial](experiments/evidence/base/serial.json) and [distributed](experiments/evidence/base/distributed.json) evidence records the individual failures.

The [audit](audits/distributed-reliability.md) documents premature publication acknowledgement, incomplete fan dispatch and false redelivery at resource ceilings. The fixes preflight capacity and expose unserved work. Tests in tests/distributed-audit.test.ts cover the original failures and boundary interactions. The distributed runtime is now distributed-v2.1. Serial 0.1.1 and both manifest schemas are preserved.

## Architecture and review map

- packages/simulation-engine/src/index.ts and distributed.ts implement read-only pre-event barriers and observations. No browser dependency was added to either library.
- apps/web/src/main.tsx loads Studio.tsx, GraphStudio.tsx or lab/Lab.tsx on demand. The serial editor moved intact apart from navigation and entry wiring.
- Under apps/web/src/lab, model.ts and storage.ts handle versioned snapshots, separate IndexedDB history, deletion, checksums, migration and quotas. queue.ts, worker.ts and execute.ts bound execution, guard identity and reduce outputs. See [architecture](experiments/architecture.md).
- stats.ts, sweep.ts and analysis.ts implement compatible paired differences, grid validation, capacity groups, SLOs and exact two-objective dominance. diagnose.ts proposes explicit variants. Views.tsx, trace.ts and report.ts present the recorded evidence. Read the [walkthrough](ui/user-guide.md).
- demos.ts drives the same validated configurations in Node and Chrome. scripts/experiments.mjs writes [all 102 replications](experiments/evidence/demos.json) with inputs, metrics, result hashes, findings, intervals, bounds and fronts. scripts/experiment-browser.mjs exercises the production build.

## Statistical results

Seeds 42, 43 and 44 each ran five simulated seconds from empty with zero warm-up. All 34 points reached the horizon. The suites use Poisson arrivals except the single-key burst. These finite transient demos do not estimate steady state. The table reports arithmetic means of per-run statistics. P95 is a mean of nearest-rank successful-exit percentiles. Success uses observed logical exits. Open roots are censored. Every seed must independently meet minimum success 0.95 and P95 ≤150 ms. Async also requires mean acknowledged job time ≤250 ms. Averages alone cannot establish a pass. See [statistical definitions](experiments/statistics.md) and [SLO rules](experiments/slo.md).

| Experiment         | Controlled settings                             | Measured result                                                                                                                         | Decision                  |
| ------------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Horizontal scaling | 1, 2, 4 backends at 150, 400, 750/s             | At 750/s successful throughput 249.60, 499.13, 747.47/s                                                                                 | Only four pass at 750     |
| SQL                | 1, 2, 4, 8 slots at 400/s                       | Throughput 83.20, 166.40, 331.93, 390.13/s. Four slots give P95 59.37 ms but success 85.5%                                              | Only eight pass           |
| Cache              | 5 vs 80 entries, skew 1 vs 4                    | Hit ratios 5.1%, 24.4%, 75.7%, 86.9% in grid order                                                                                      | Both 80-entry points pass |
| Cold burst         | 100 simultaneous requests, coalescing off vs on | Origin calls 100 → 1, P95 578 → 14 ms                                                                                                   | Fail → pass               |
| Dependency retries | 0, 1, 2 retries                                 | Attempts per root 1.000, 1.998, 2.994. Throughput stays 0.533/s                                                                         | All fail                  |
| Async              | 2 or 16 workers, queue 10 or 100                | Two workers give mean job delays 171.06 and 1208.15 ms. Sixteen give 31.00 ms each. Logical P95 is zero with immediate acknowledgements | Only sixteen pass         |
| Commerce           | Worker and SQL slots varied jointly             | See trade-offs below                                                                                                                    | One pass                  |
| Capacity           | 50, 125, 175, 250/s                             | First failure 250/s                                                                                                                     | Three passes              |

### Capacity and variability

| Nominal /s | Successful /s | Mean run P95 ms | Success fraction | All seeds |
| ---------: | ------------: | --------------: | ---------------: | --------- |
|         50 |         46.13 |           16.63 |                1 | Pass      |
|        125 |        120.40 |           37.07 |                1 | Pass      |
|        175 |        161.47 |          103.15 |            0.957 | Pass      |
|        250 |        166.07 |          107.51 |            0.688 | Fail      |

At 175/s the three throughput values were 162.6, 162.4 and 159.4/s. Median 162.4, sample SD 1.793, range 159.4–162.6 and two-sided 95% Student t interval 157.01–165.92/s with two degrees of freedom. Success fractions were 0.95760, 0.95981 and 0.95221. The highest verified pass was 175/s. The next point was 250/s. Intermediate loads are untested. The change in mean successful throughput was only 4.6/s for 75/s extra nominal load. See [capacity rules](experiments/capacity-planning.md). The browser [capacity capture](experiments/evidence/capacity.png) shows a separate constant-rate sweep with the same pass/fail boundary.

### Counterfactual and cost evidence

In a constant-rate 400/s browser run, store showed saturation and refusals. The generated two-to-four connection variant increased measured throughput from 166.4 to 332.8/s, with paired difference 166.4/s and P95 108 → 60 ms. Both failed the success threshold. The deterministic repeats show no seed variability for these metrics. No general recommendation follows. The burst suite independently tested a successful coalescing hypothesis. See [diagnosis](experiments/bottleneck-analysis.md).

The Commerce suite assumes 2 units per app instance, 1 per app slot, 2 per SQL connection, 0.01 per configured cache entry and 0.5 per worker. The [cost model](experiments/cost-model.md) minimizes cost and maximizes throughput here. A point can be nondominated while violating an objective.

| Worker / SQL slots | Cost | Successful /s | P95 ms | Front | SLO  |
| ------------------ | ---: | ------------: | -----: | ----- | ---- |
| 2 / 2              | 13.5 |         65.93 | 150.56 | Yes   | Fail |
| 2 / 8              | 25.5 |         73.87 |  32.12 | No    | Fail |
| 16 / 2             | 20.5 |        331.60 | 152.15 | Yes   | Fail |
| 16 / 8             | 32.5 |        389.47 |  33.59 | Yes   | Pass |

## Browser and performance evidence

[Production Chrome log](experiments/evidence/browser.json), [legacy serial log](experiments/evidence/serial.json), [distributed parity log](experiments/evidence/distributed.json). Chrome 159.0.8154.59 at 1440 × 960, Node 22.20.0, pnpm 10.28.2, Windows 11 Home Single Language, i7-12650H, 16 logical CPUs, 16,868,974,592 bytes installed RAM.

The browser exercised a v1 IndexedDB upgrade and corrupt record removal, multiple projects, replay identity, duplication, per-seed execution, a measured counterfactual, parameter sweeps, SLOs, capacity, frontier, nested trace, all three report formats, configuration export/import, cancellation and reload. Two Commerce batches compared every reported metric across 24 browser replications to Node using exact null equality and tolerance 1e−9 × max(1, |reference|) for numbers. No page errors. Prior suites passed 20 serial groups and 13 distributed comparisons. Screenshots were inspected. Duplicate test actions were collapsed and a tab scroll regression fixed and asserted.

[Experiment](experiments/evidence/experiment.png) · [Comparison](experiments/evidence/comparison.png) · [Capacity](experiments/evidence/capacity.png) · [Pareto](experiments/evidence/pareto.png) · [Observations](experiments/evidence/series.png) · [Trace](experiments/evidence/trace.png)

| Browser action                                |      Elapsed ms |
| --------------------------------------------- | --------------: |
| Single seed including cold startup            |          376.87 |
| Three seeds                                   |          330.40 |
| Four points × three seeds                     |          967.90 |
| Repeated Commerce grids                       | 953.60, 1009.80 |
| Traffic envelope suite                        |          980.56 |
| Large Commerce, 1,265,694 events              |         3555.91 |
| Cancel to stopped and archived                |          170.06 |
| Chart navigation through two animation frames |           84.49 |

Action measurements include Playwright, rendering and archive acknowledgement where applicable. Earlier 130 and 240 virtual second fixtures fell below one million events. The passing 360 second fixture increases operation and event budgets and retains the same event-count assertion. Node summary assembly took 0.46–9.54 ms per suite, excluding execution and file output. A 25 ms main-thread timer recorded 697 ticks, P95 gap 30.6 ms and largest gap 65 ms across the session. Observed Worker count peaked at two as configured, 23 started, zero remained. Sampled JS heap after consecutive Commerce batches rose from 18,099,101 to 26,411,693 bytes with additional retained history. These are neither peak nor forced-GC measurements. The database held 25 records totaling 1,542,674 body bytes. The bundle entry fell from 522,533 to 192,888 bytes after splitting. Lab JS was 43,145 bytes and its Worker 107,590 bytes. Other shared chunks still load. The size warning cleared. Vite still warns about the React Flow use-client directive.

Baseline [repetitions](experiments/evidence/base/repeated.json), [stress](experiments/evidence/base/stress.json), [sorting](experiments/evidence/base/sorting.json) and [distributed fixtures](experiments/evidence/base/experiments.json) include the 1,199,980-event serial median 7949.49 ms and 1,406,363-event Commerce median 10404.01 ms under concurrent load. Workloads and measurement boundaries differ from the Chrome test. No speedup is inferred.

## Verification and reproduction

The final Vitest run passed 167 tests in 21 files with zero failures or skips. This includes 142 previous tests, 14 new distributed cases and 11 experiment tests. The full check also runs strict type checking, compilation, four schema comparisons, both serial demos, analytical checks, normalized replay and Prettier. The frozen install reported an ignored esbuild dependency script. The installed esbuild binary successfully built the demo runner.

Run in the root in order with installed Chrome and loopback port 4182 free. The evidence scripts refresh their output files. Preserve copies for comparison.

```powershell
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm check
node_modules\.bin\vitest.cmd run tests/distributed --coverage --coverage.include=packages/simulation-engine/src/distributed.ts --coverage.include=packages/simulation-engine/src/models.ts --coverage.reportsDirectory=coverage/p4final
node scripts/experiments.mjs
node scripts/experiment-browser.mjs
node scripts/studio.mjs
node scripts/distributed-browser.mjs
```

Earlier browser scripts were run with output isolated beneath coverage/p4base and coverage/p4post using copies of examples, compiled package trees, apps/web/dist and pnpm-lock.yaml in matching relative locations. From those directories run node ../../scripts/studio.mjs and node ../../scripts/distributed-browser.mjs. For baseline performance use node ../../benchmarks/run.mjs --audit, node --expose-gc ../../benchmarks/stress.mjs, node ../../benchmarks/profile.mjs and node ../../benchmarks/distributed.mjs. Mutation commands are node scripts/mutations.mjs and node scripts/distributed-mutations.mjs. The audit used script copies redirecting only measurement destinations to coverage/p4mut to preserve historical reports.

## Acceptance matrix

| Criterion                                                | Outcome        | Evidence                                                                                                                                                      |
| -------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Previous checks                                          | Pass           | Four schemas, original 142 tests including 3,200 differential scenarios, 92 analytical checks, 66 replay matches, prior browser workflows and mutation checks |
| Reliability and coverage                                 | Pass in scope  | Three fixed defects. 42 distributed tests. Scoped V8 lines 99.57%, branches 94.49%, statements 98.07%, functions 98.73%                                       |
| Immutable snapshots and local projects                   | Pass           | records.test.ts, migration, deletion, reload, add-only storage                                                                                                |
| Multi-seed replay, controlled comparisons and statistics | Pass           | stats.test.ts, execution.test.ts, matched Chrome metrics and replay identity                                                                                  |
| Bounded execution and real sweeps                        | Pass           | Pool identity and cancellation tests, 34 points, 102 runs                                                                                                     |
| Qualified capacity and missing data                      | Pass           | analysis.test.ts, nonmonotone and partial classifications, measured bounds                                                                                    |
| Diagnosis and counterfactuals                            | Pass           | diagnose.test.ts and executed SQL variant                                                                                                                     |
| Assumption costs and dominance                           | Pass           | Manual cost and dominance fixtures, Commerce frontier                                                                                                         |
| Bounded observations and traces                          | Pass           | Time barrier, frequency and trace invariance, nested Chrome records                                                                                           |
| Reports and product navigation                           | Pass in Chrome | Escaping and incomplete status tests, exports and inspected captures                                                                                          |
| Performance limits                                       | Measured       | Timing, heartbeat, heap samples, storage bodies, Worker lifecycle and split assets above                                                                      |

## Remaining limits

No browser portability or accessibility claim beyond the tested Chrome workflows. Short demos, fixed models, finite buffers, time censoring and incomplete internal random pairing constrain inference. The program has no production calibration. Read [trace selection](observability/tracing.md) and [time series](observability/time-series.md) before using sampled evidence. Busy page exits can lose in-progress work. Local quotas, main-thread rendering and serialization, cache scans and exact latency storage limit scale. No infrastructure failure scheduler, autoscaling, services, collaboration, AI or deployment was added.
