# ArchFlow Phase 5 engineering report

16 December 2026 · Local desktop simulation and review boundary

## Executive verdict

Pass within the documented simulated fault and pooled-resource model. No unresolved critical or high-severity correctness defect was confirmed in this scope. The acceptance result applies to software behavior. Several architectures failed their modeled objectives. No experiment targeted a deployed system. Phase 6 remains outside scope.

## Checkpoint and baseline

Reviewed repository instructions, progress, prior plans, engineering reports, audit limitations, distributed semantics, controller dependencies, archive validation and Phase 4 measurements. Reviewed 62 staged Phase 4 files, checked whitespace and screened tracked content for secret patterns. Created local commit f3347dc099ad46ba6854a2a0c3e48813c0e14eb6. No push. Earlier published figures and screenshots remain unchanged. The [baseline evidence](chaos/evidence/baseline/) separates this machine's reruns.

The first baseline invocation passed 167 repository tests but found seven copies under the temporary evidence directory that could not import workspace dependencies. I isolated that copy from test discovery and regenerated the demos using the repository source with only the output directory redirected. A transient esbuild path error from the earlier copied runner was resolved by that change. The clean baseline then passed installation, build, type checks, four schemas, 167 tests, 3,200 differential scenarios within those tests, 92 analytical checks, 66 normalized replays and formatting. The previous mutation checks detected ten serial and six distributed changes. All 20 serial groups, 13 distributed comparisons and Phase 4 browser workflows passed. The previous benchmark runner, memory stress, sorting profile, distributed fixtures and all 102 Phase 4 replications were executed.

## Architecture and semantics

- [Contracts](../packages/contracts/src/chaos.ts) add an optional version 1 chaos plan inside a validated Phase 4 snapshot. Chaos execution identifies itself as chaos-v1. Legacy manifests have no new implicit behavior. The Worker, sweeps, configuration export and restored histories revalidate plans against each specific graph.
- [Dispatch](../packages/simulation-engine/src/distributed.ts) merges the existing heap with [infrastructure state](../packages/simulation-engine/src/infrastructure.ts). Restore, restart and activation precede probes, scale commits, scale evaluation and ordinary tied events. The controller consumes actual event budget. Sampling consumes no event budget. See [order and ownership](chaos/event-semantics.md).
- [Fault models](chaos/fault-models.md) cover explicit application outages, service multipliers, SQL capacity and outage, cache flush or cold outage with optional fallback, seeded external failures, edge delay, disconnection, seeded loss and worker interruption. Network effects are fixed at dispatch. Existing services finish unless explicitly interrupted. Outstanding children keep ownership. An old cache generation can still reply but cannot refill the new cache. Worker interruption consumes one delivery and applies the job's bounded retry policy. Stale releases do nothing.
- [Health checks](chaos/health-checks.md) filter routing only after consecutive samples. A physically failed destination may still be selected until exclusion. With no eligible destination the attempt fails. Per-destination routing, pre-detection exposure and selections with exclusions remain distinguishable.
- [Scaling](chaos/autoscaling.md) uses measured FIFO depth, hysteresis, bounded increments, cooldown and startup and drain delays. One app or worker pool scales. Shared service slots represent homogeneous instances. Reduced capacity blocks new starts while excess active work finishes.
- [Designer and timeline](../apps/web/src/lab/Designer.tsx) integrate into the existing local experiment workspace. [Execution](../apps/web/src/lab/execute.ts) and [statistics](../apps/web/src/lab/stats.ts) preserve separate per-seed summaries. Intervals use successful exits and every terminal outcome. [Recovery](chaos/recovery.md) requires sustained post-restoration evidence. [Metrics](chaos/metrics.md) distinguish degraded time, total loss, unknown bins, availability and outstanding work. [Architecture](chaos/architecture.md) specifies bounds.

## Executed experiments

[Exact configurations, seeds, observed values, per-run evidence, uncertainty and paired comparisons](chaos/evidence/suites.json) · [Executable suites](../apps/web/src/lab/suites.ts)

Ten suites cover 22 variants and 66 replications, all reaching the horizon. Each uses seeds 42, 43 and 44. Eight simulated seconds, first 500 ms excluded from observation. Poisson external input. Default incident begins at 2,000 ms and lasts 2,000 ms. The full schedule in each snapshot overrides these defaults. Sustained recovery needs three consecutive full 250 ms bins after the last restoration, at least 90% successful logical exits and throughput of at least half the initial nominal rate. Whole-run objectives require every seed to have success ≥95%, successful P95 ≤150 ms and timeout fraction ≤5%. This is a small transient study.

| Suite           | Settings                                                                                                           | Successful exits/s, in setting order | Observed evidence                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · application | 160/s. Single, two with 250 ms probes, two with 25 ms probes. Two samples for exclusion and return. Restart 250 ms | 104.62 / 155.02 / 157.69             | Mean exposed routes 44.33 / 22.33 / 2.33. Both redundant variants passed. Single failed.                                                                |
| B · SQL         | 120/s, 5× duration, two vs four connections, 100 ms timeout                                                        | 56.76 / 80.58                        | Peak queues 120 / 112. Timeout fractions 44.6% / 31.8%. Mean confirmed recovery delay 2,833 / 1,417 ms. Both failed.                                    |
| C · cache       | 350/s, five keys. Fail closed, bypass, bypass plus coalescing after restart                                        | 254.58 / 297.78 / 325.56             | Origin calls 10 / 1,124.67 / 711. Both fallback cases reached 200 queued. All failed.                                                                   |
| D · retries     | 70/s, 8× partner service, timeout 80 ms, zero vs three retries                                                     | 17.42 / 13.56                        | Attempts per root 1.000 / 3.384. One of three zero-retry seeds recovered, at 4,000 ms after restore. No three-retry seed recovered. Both failed.        |
| E · breaker     | 110/s, partner failure probability 1, direct vs breaker                                                            | 79.11 / 75.91                        | Mean calls to partner 816 / 582.33. The breaker reduced downstream work and also reduced logical throughput. Both failed.                               |
| F · worker      | 50/s, interruption and redelivery, two vs four slots                                                               | 47.96 / 47.96                        | Mean peak waiting 93.33, one redelivery on average. Mean acknowledged job time 664.05 / 401.47 ms. Both logical SLOs passed.                            |
| G · flash       | 140 → 800 → 140/s at 2 s and 5 s. Fixed vs elastic                                                                 | 184.27 / 345.78                      | Mean breach duration 3,083 / 1,167 ms. Elastic averaged 9.33 decisions and 17.6 assumed cost units. Neither passed. No fault restoration was scheduled. |
| H · compound    | 160/s, app outage, SQL cap, cache bypass and branch loss. Static vs expanded SQL, buffer and elastic workers       | 140.84 / 140.71                      | Mean service availability 72.0% / 72.7%. Both failed.                                                                                                   |
| I · commerce    | H with interrupted workers, delayed restart, added network delay, timeout and retry                                | 106.80 / 116.31                      | During disruption 23.69 / 47.26 successful exits/s. Peak total waiting 72 / 206.67. Job delay 155.46 / 333.44 ms. Both failed.                          |
| Admission gate  | 160/s, service 3× slower, 10,000 vs 100 tokens/s                                                                   | 140.09 / 97.56                       | App calls 1,186 / 750. The gate avoided demand by refusing traffic. Neither passed.                                                                     |

Means use equal seed weights. Success throughput uses virtual seconds. Availability measures time satisfying the configured interval criteria. It can differ from the exit success fraction. Censored recovery delays remain undefined. The direct comparisons use matched external arrivals with distinct component and fault streams. Different topology or routing can consume different internal draws. Multiple simultaneous changes in H and I cannot identify individual causal effects.

For I the paired difference in overall successful throughput was +9.51/s with two-sided 95% Student t interval +3.96 to +15.07/s. The paired availability change was +0.0578 with interval −0.0334 to +0.1490. These intervals use three per-seed differences, sample SD and two degrees of freedom. No individual request is an independent replication. The short runs and many comparisons preclude a general reliability conclusion.

## Verification and confirmed corrections

The [validation notes](chaos/validation.md) describe the hand fixtures and the [independent integer tick reference](../tests/chaos-reference.test.ts). The oracle matched 1,750/1,750 new cases, 250 per family, with no counterexample. Together with legacy scenarios this gives 4,950 differential inputs. Direct engine comparisons against the saved checkpoint matched 42 complete fault-free results across all 14 distributed examples and three seeds. The 102 Phase 4 demo result identities matched the baseline. Archive, sampling, controls and statistical checks remain in the full suite.

| Issue                                         | Reproduction and correction                                                                                                                                                                                           | Status           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| High · recovery dispatch at pending ceiling   | Three slots and three waiting jobs, next arrival pending, limit three at 25 ms. The recovery pump started three jobs despite room for two completions. Check capacity before dequeuing. The third job remains queued. | Fixed and tested |
| High · mutable report escaped into the engine | Editing a returned mid-run plan changed a future target. Clone plan, transitions, states and routes when returning a report. A modified copy now leaves subsequent execution unchanged.                               | Fixed and tested |
| Ambiguous breaker evidence                    | Replies and transitions both used open. Emit explicit state markers. The deterministic fixture now checks open at 0, half-open at 20 and closed at 28 ms.                                                             | Fixed and tested |

The [adversarial fixtures](../tests/chaos.test.ts) include the 25-case budget matrix, tied startup and failure, all backends lost, repeated failure, interruption and stale completion, queue ownership, post-flush followers, restoration at timeout, cancellation and fresh replay. Global balances cover generated roots versus terminal exits and open roots, attempts versus settled and open, children versus joined and open, operations versus finished and open, and accepted jobs versus acknowledgements, dead letters and outstanding jobs. Assertions also reconcile initial and final window stocks. No drain or rollback is inferred at a limit.

[Eight new targeted mutations](chaos/evidence/mutations.json) were detected, including wrong ordering, missing pending check, delayed exclusion, wrong startup, missing cooldown, premature recovery, duplicate release and double redelivery. All 16 original mutations were detected on rerun. A concurrent legacy mutation invocation stopped on a harness assertion. The diagnostic rerun used the same mutation set and assertions. The precise cause of the transient failure was not established.

| V8 scope using chaos tests only      | Statements | Branches | Functions |  Lines |
| ------------------------------------ | ---------: | -------: | --------: | -----: |
| infrastructure.ts                    |     98.81% |   97.22% |      100% | 99.54% |
| infrastructure.ts and distributed.ts |     92.57% |   87.99% |    94.94% | 93.87% |

The scope excludes browser code and contracts. Residual paths include defensive collision and unknown-control checks and marker overflow. The evidence does not prove all combinations safe.

## Browser verification

[Chrome run](chaos/evidence/browser.json) · [Legacy studio](chaos/evidence/serial.json) · [Distributed comparisons](chaos/evidence/distributed.json) · [Experiment suite](chaos/evidence/experiments.json) · [102 replay identities](chaos/evidence/replay.json)

Chrome 159.0.8154.59, desktop viewport 1440 × 960. The production harness rejected a zero-duration fault, configured an east outage with delayed restoration, health probes and west scaling, ran three seeds, selected an actual failed interval, compared compound policies twice, checked CSV, HTML and JSON, cancelled a complex run, reloaded history and replayed the saved configuration. All 12 Commerce browser replications matched the Node metric reference within 1e−9 × max(1, |reference|), with exact null checks and matching recovery timestamps. No precision adjustment or cross-platform fingerprint assumption. No uncaught page errors.

[Designer screenshot](chaos/evidence/designer.png) · [Resilience timeline](chaos/evidence/timeline.png) · [Commerce comparison](chaos/evidence/comparison.png)

The inspected regional fixture failed at 1,000 ms, was excluded at 1,100, restarted at 2,200, physically restored at 2,400 and eligible at 2,500. Its two-bin confirmation came at 3,000. These are engine observations for seed 42, distinct from the three-bin demo settings. The earlier browser workflows passed again with 20 serial groups, 13 distributed comparisons and the Phase 4 experiment workflows.

## Performance and memory

Node 22.20.0, pnpm 10.28.2, Intel Core i7-12650H, Windows 11 Home Single Language, 16,868,974,592 bytes installed RAM. [Raw repetitions and inputs](chaos/evidence/benchmark.json). One warm-up plus three measured executions per fixture in one process. Timings include construction, event batches of up to 16,384, memory sampling and final aggregation. RSS is the largest sampled process value across measured runs. The benchmark preceded the final split of breach duration into degraded and no-success fields. The final Chrome and alternating controls used the updated implementation.

| Workload                 |    Events |   Roots | Median ms | Events/s | Operations/root | Max pending | Sampled RSS MiB |
| ------------------------ | --------: | ------: | --------: | -------: | --------------: | ----------: | --------------: |
| Fault-free commerce      |    13,951 |   1,281 |        31 |  455,510 |            7.58 |          47 |              84 |
| SQL slowdown             |     3,765 |     960 |        21 |  182,132 |            2.00 |          30 |              89 |
| Compound commerce        |    16,804 |   1,281 |        68 |  248,356 |            9.11 |          84 |              85 |
| Retry storm              |     5,664 |     540 |        15 |  374,368 |            6.33 |          66 |              86 |
| Dynamic scaling          |     8,796 |   3,043 |        22 |  395,202 |            2.00 |          11 |              85 |
| Large compound           | 1,385,164 | 144,000 |     4,526 |  306,055 |            7.44 |          30 |             101 |
| Prior large fault-free   | 1,265,694 | 144,000 |     2,577 |  491,095 |            6.66 |          19 |             102 |
| Current large fault-free | 1,265,694 | 144,000 |     4,101 |  308,668 |            6.66 |          19 |             106 |

All reached the horizon. The initial sequential fault-free comparison showed a substantial slowdown. [Short alternating control](chaos/evidence/control.json) and [long alternating control](chaos/evidence/long.json) used a direct run without per-batch memory sampling and reversed version order on alternate passes. Six long measurements per version gave 2,252 ms prior and 2,342 ms current medians, about 4% slower. The latest series includes a 4,505 ms outlier. CPU samples concentrated in callbacks, call dispatch, batch processing, travel and event scheduling. The initial difference was not reproduced at the same magnitude. Contention, runtime variance and changed measurement boundaries prevent isolating a cause. No speedup claim.

Browser end-to-end submission took 440 ms for the three-seed designer run. Two six-replication Commerce grids took 1,009 and 2,719 ms during concurrent checks. Cancellation through recorded stop took 226 ms. A 25 ms page timer produced 583 samples, P95 gap 28.6 ms and largest gap 73.8 ms. Sampled page JS heap was 15,390,346 then 14,444,524 bytes. These samples exclude full Worker memory and cannot establish peak usage or absence of leaks.

## Commands and exit status

From the workspace root, with installed Chrome and loopback port 4182 available, run these sequentially. Evidence scripts write their measurements. Preserve published files before regenerating them.

```powershell
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm check
node_modules\.bin\vitest.cmd run tests/chaos --coverage --coverage.include=packages/simulation-engine/src/infrastructure.ts --coverage.include=packages/simulation-engine/src/distributed.ts --coverage.reportsDirectory=coverage/chaos
node scripts/chaos-mutations.mjs
node scripts/chaos.mjs
node scripts/chaos-browser.mjs
node benchmarks/chaos.mjs
node benchmarks/chaos-control.mjs
node benchmarks/chaos-control.mjs --long
```

See [validation setup](chaos/validation.md) for the optional Phase 4 build copy required by the comparison harness. The legacy commands were node scripts/studio.mjs, node scripts/distributed-browser.mjs, node scripts/experiments.mjs, node scripts/experiment-browser.mjs, node scripts/mutations.mjs and node scripts/distributed-mutations.mjs. Use the isolated layout from the [previous report](phase-4-report.md) under coverage/p5base and coverage/p5post. Run the demo generator from root with its evidence path redirected. Previous performance commands were node benchmarks/run.mjs --audit, node --expose-gc benchmarks/stress.mjs, node benchmarks/profile.mjs and node benchmarks/distributed.mjs.

The full tests passed 188/188 across 24 files, zero failures and zero skips. The first post-change gate reached formatting and flagged scripts/chaos-browser.mjs. It was reformatted. Successful reruns and measured harnesses exit 0. The frozen install reports ignored esbuild build scripts. Installed esbuild executed the actual demos. Vite retains its React Flow use-client directive warning.

## Acceptance matrix

| Criterion                           | Result                 | Basis                                                                                                                            |
| ----------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Previous verification               | Pass                   | 167 earlier tests, four schema checks, 92 analytical comparisons, 66 historical matches, legacy Chrome and 16 previous mutations |
| Fault-free compatibility            | Pass in measured scope | 42 complete graph results and 102 experiment identities                                                                          |
| Validated deterministic schedule    | Pass                   | Strict plan, target validation, overlap checks and ordered ties                                                                  |
| Resource ownership and conservation | Pass in tested cases   | Per-event assertions, recovery preflight, cancellation and stale release fixtures                                                |
| Failover                            | Pass                   | Probe thresholds, failed routing, full exclusion and re-entry                                                                    |
| Scaling                             | Pass                   | FIFO-driven policy, bounded counts, startup, cooldown, delayed removal and cost                                                  |
| Recovery integrity                  | Pass                   | Bin criteria, partial/no-success cases, unknown and censored recovery                                                            |
| Resilience experiments and timeline | Pass                   | Ten suites, 66 runs, measured markers and comparison exports                                                                     |
| Independent reference and mutations | Pass                   | 1,750 new cases, eight new mutants detected                                                                                      |
| Browser and headless equivalence    | Pass in Chrome         | 12 multi-seed replications, reload, invalid schedule and cancellation                                                            |
| Performance and limits              | Measured               | Large faulted run, alternating controls, memory samples and bounded histories                                                    |
| Unresolved high or critical defect  | None confirmed         | Scope limited to the documented model and exercised paths                                                                        |

## Limits and review boundary

Read the [limitations](chaos/limitations.md) before interpreting these results. Recovery can be censored and does not imply background completion. Prefixes can omit late markers, and the first seed is diagnostic. Short transient experiments cannot guarantee annual availability. Performance remains variable. Independent references cover selected models only. Other browsers, platforms and accessibility combinations remain unverified. No backend, production injection, deployment, collaboration, orchestration or AI work was added. Stop for review at Phase 5.
