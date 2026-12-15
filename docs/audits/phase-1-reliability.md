# Phase 1.5 • Independent reliability audit

**Verdict — Pass for the documented serial-v1 model on the tested runtimes.** Three reproduced runtime defects were corrected. No known unresolved critical or high-severity correctness finding remains. Browser agreement is numerical. Performance regression risk, trace selection bias and finite test scope remain. This verdict covers a standalone kernel. It provides no assurance of production infrastructure capacity or a deployed browser application.

## Baseline and scope

On 2026-12-15, git status -sb reported main without commits, and git rev-parse --verify HEAD returned no revision. All 60 nonignored files were untracked. Before edits, the complete set listed by git ls-files --cached --others --exclude-standard was captured using tar.exe. [Baseline archive](baseline.tar) SHA-256 is `b131539fa7ecaa8eb65a3ac8a78b46c4ad50658a09dd5086447df60e2a39823d`. The checksum makes changes detectable. It is not a signature or immutable storage guarantee. Restore only to an empty directory. No reset, commit or staging was used.

The original engine and contracts were 0.1.0, Node 22.20.0 win32-x64, pnpm 10.28.2, TypeScript 5.9.3, Zod 4.3.6, Ajv 8.20.0, fast-check 4.5.3, Vitest and its V8 provider 4.1.9, Prettier 3.8.1 and Node typings 22.19.11. The lockfile in the archive preserves transitive versions. The audit adds only development dependencies playwright-core 1.58.2 and esbuild 0.27.3. Engine version advances to 0.1.1. No application or server code was added.

Original build digest `ac1604f94f9c831ab5e67067070a046da13a6d82795f21416b2e008097778c2e`. Audited build digest `6e31cb9dbc6b2911f161e3cbcd225a650b64d69ae7c551efd54b7c81b3636f7f`. The Node adapter hashes compiled JS and the lockfile. [Historical data](../simulation/replicates.json), [comparison](../simulation/comparison.md), [original quota stop](../simulation/quota-stop.json) and [benchmark trials](../benchmarks/results.json) remain separate from audit data.

The review covered each engine and contracts source, parser, event definition, schema exporter, analytical and benchmark runner, demonstrations and all original tests. Inspect the [machine-readable findings register](findings.json) for function names and triggers.

## Findings

| ID  | Severity or type  | Source                     | Reproduction                             | Expected                      | Observed                                        | Action and status                                       |
| --- | ----------------- | -------------------------- | ---------------------------------------- | ----------------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| A01 | High              | Simulation.reset           | Replace public manifest then reset       | Reuse validated snapshot      | Version 999 accepted                            | Frozen facade and private mutable state, fixed          |
| A02 | Medium            | metrics.ratio              | Cancel after minimum-positive transit    | Round-trip safe numbers       | Infinity became null in JSON                    | Explicit null on overflow, fixed                        |
| A03 | Medium            | Simulation constructor     | Invalid seed plus own serialization hook | Reject non-data configuration | Hook replaced input                             | Bounded descriptor-based encoding, fixed                |
| A04 | Test gap          | averages and runtime tests | Change denominator to arrivals           | Mutation detected             | Original tests passed                           | Independent comparison and focused case added           |
| A05 | Model sensitivity | scheduler.earlier          | 15 ms transit, tied releases             | Insertion priority            | Five drops versus zero under alternate priority | Policy retained                                         |
| A06 | Portability       | Stream.exponential         | Chromium versus Node                     | Tolerant agreement            | Five numeric differences                        | Isolated to log1p, documented                           |
| A07 | Sampling          | Traces.record              | Long warm-up                             | First N only                  | Can miss all measured arrivals                  | Optional fromMs offset added                            |
| A08 | Performance       | Latencies.summary          | Repeated large result calls              | Exact ranks                   | Each call sorts again                           | Use inspect for polling, documented                     |
| A09 | Environment       | Worker bootstrap           | Initial module Blob                      | Worker starts                 | Bootstrap failed                                | Classic bundled Worker verified, module path unverified |

All three [minimal regressions](../../tests/audit-defects.test.ts) failed against the original implementation and passed after correction. Direct object inputs are data-only. A JavaScript caller with executable Proxy traps or control of the host is outside that boundary. Use bounded JSON for untrusted interchange. Tests cover malformed documents, 300 generated unexpected fields, missing and extra keys, unsupported versions, graphs, a 12000-level nested array, oversized inputs, special numeric values, cycles, accessors, mutation and sparse or excessively large arrays.

## Independent evidence

- [Differential method and adversarial fixtures](differential-testing.md). The 1200 generated scenarios all matched. 360 had drops. Altering release priority changed loss totals in ten. No mismatches required minimization. All ten targeted mutants were ultimately detected.
- [Metrics populations](../simulation/metrics.md). Root generation uses arrivals. Latencies use successful exits, and error and drop rates use all terminal exits. Wait duration uses starts, service duration uses local completions, wait probability uses admissions. Depth and utilization use clipped state integrals. With a long occupied slot and no queue, a window containing only rejected deliveries has unit drop rate, zero throughput and null latency. Entering stock accounts for pre-window arrivals. Censored roots do not become successful samples.
- [Runtime checks](../../tests/adversarial.test.ts). Compare budgets and cancellation with unrestricted committed prefixes, including traces and next event. A blocked release leaves its active slot and waiter intact. Reset reconstructs deterministic initial conditions. Invalid time increments stop before mutation. No mid-pop external controls exist. This evidence covers supported inputs and quota paths, not arbitrary internal memory faults.
- [Replay record](data/replay.json). All 60 original analytical hashes, five benchmark manifests and the overload demo matched after replacing only engineVersion in an in-memory comparison copy. Original and current fingerprints are retained. Canonical JSON sorts keys and preserves array order. Reordering graph arrays changes configuration identity while preserving the tested visit histories, outcomes and station metrics by ID. Machine details, clocks and trace choices remain outside the result hash. SHA-256 detects differences, not authorship.
- Stream state hashes collide for service IDs nk9tcwi and n1thjj6p at seed 42 (1676764563). The constructor rejects the pair as required. The uniform conversion adds half a unit to an unsigned word before dividing by 2^32, excluding both endpoints. No draw is made for fixed times or tracing. A positive delay lost at a large timestamp gives invalidState.
- Startup traces miss late congestion and rare events. The third constructor argument selects the first N roots at or after an explicit virtual timestamp. It can target the measured window or late congestion without extra PRNG consumption. Retention stays bounded at 256. Exiting after the threshold does not make an earlier arrival eligible. Neither mode is representative sampling.
- [Browser and Worker evidence](browser-compatibility.md). Both measured browsers completed 359262 events in 88 batches and acknowledged pause, resume and cancellation. Five low-bit differences were isolated by diagnostic replay.
- [Performance and memory](performance-review.md). All historical medians increased. Peak logical pressure included 90052 pending events, 95000 live roots, 94999 queued roots and 999850 exact latency samples in separate tests. Sampled heap recovered after reset. No universal memory guarantee follows.

## Analytical evidence

The unchanged single-station checks passed 48/48. See [Phase 1 expectations, errors, SE and tolerances](../simulation/comparison.md). The [predeclared tandem design](protocol.md) used 40 new replications with 35320261 pops, no drops and maximum measured waiting depth 41 of 100000. All 44 comparisons passed. [Full table](data/tandem.md) and [raw seeds](data/tandem.json) include every station's utilization, waiting duration and population, throughput and total residence. Below are network means in ms. SE is across the ten seeds in each cell.

| Service rates/s | Expected | Observed |     SE | Relative error | Limit | Result |
| --------------- | -------: | -------: | -----: | -------------: | ----: | ------ |
| 80 / 120 / 120  |  83.3333 |  83.1393 | 0.2271 |        0.2328% |    5% | Pass   |
| 120 / 80 / 120  |  83.3333 |  82.8746 | 0.1533 |        0.5505% |    5% | Pass   |
| 120 / 120 / 80  |  83.3333 |  83.0738 | 0.3548 |        0.3114% |    5% | Pass   |
| 100 / 100 / 100 |       75 |  74.8047 | 0.1025 |        0.2603% |    5% | Pass   |

Maximum absolute utilization error 0.001217 versus 0.01. Largest relative errors were 1.100% waiting, 0.7092% population and 0.1464% throughput, against 5%, 5% and 1%. Infinite-buffer stationary Jackson theory is a reference for the tested stable exponential tandem only. No accepted run saw a full queue. This comparison does not generalize to finite-loss, overloaded or deterministic systems. Shared seed numbers across placements are paired, not extra independent observations.

## Verification commands

From the repository root on the recorded environment. The data directory is included. Audit commands refresh audit outputs. The original benchmark command without --audit and the original analytical command without --check write historical paths, so avoid those when preserving the baseline.

```powershell
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm check
node_modules\.bin\vitest.cmd run --coverage --coverage.include="packages/simulation-engine/src/**/*.ts" --coverage.reportsDirectory=coverage/audit
node scripts/tandem.mjs
node scripts/browser-audit.mjs
node scripts/mutations.mjs
node benchmarks/run.mjs --audit
node --expose-gc benchmarks/stress.mjs
node --cpu-prof --cpu-prof-dir=coverage --cpu-prof-name=audit.cpuprofile benchmarks/profile.mjs
node scripts/replay-audit.mjs
```

The original frozen install and pnpm check passed with 78 tests. An extra coverage call during regression development picked up the three deliberately failing new tests and exited 1. Running just the original seven test files independently reproduced original coverage. The first adversarial transit fixture also failed because it hit the limit at an arrival. The corrected timing now forces a release at the ceiling. Mutation test subprocesses intentionally return 1 for a detected fault. The harness requires a concrete assertion failure. All final commands above exited 0.

| Measurement                     |   Original |          Audited |
| ------------------------------- | ---------: | ---------------: |
| Tests passed / failed / skipped | 78 / 0 / 0 |       97 / 0 / 0 |
| V8 statements                   |     97.72% | 97.69% (382/391) |
| V8 branches                     |     95.57% | 96.09% (271/282) |
| V8 functions                    |       100% |     100% (65/65) |
| V8 lines                        |     98.43% | 98.01% (346/353) |

Coverage applies only to engine source. The 19 additional cases consist of three regression cases, two differential tests and fourteen adversarial cases. The extended scripts run separately from the default gate. No application UI, service, collaboration or additional model has been implemented. Remote CI, non-Chromium engines, deployed module workers and production workload fidelity remain unverified.
