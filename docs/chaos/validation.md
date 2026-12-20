# Validation and independent checks

Start from the [Phase 5 report](../phase-5-report.md). tests/chaos.test.ts contains 19 focused cases. tests/chaos-reference.test.ts contributes one randomized differential test. apps/web/src/lab/resilience.test.ts covers the browser-neutral archive adapter and loss stream invariance.

## Independent tick oracle

Seeds 1 through 1750 inclusive use a local linear congruential generator for parameters. The seven equally represented families are application outage, reduced SQL capacity, SQL service slowdown, worker outage with finishing work, source-link disconnection, app scaling and worker scaling. The reference advances in 1 ms ticks with integer service times and gaps. It tracks an array of finish timestamps, waiting counts and a delayed scaling decision. It imports no production queue, event heap, controller or metric collector. The driver constructs a graph and compares observed starts, root outcomes, job acknowledgements, final queue and active work and scaling decision times. Every mismatch reports its seed. All 1,750 agreed. This oracle does not independently verify probabilistic sampling, arbitrary DAGs, cache coherence, complex retry chains or health detection.

## Exact and adversarial cases

At 100 requests/s with 8 ms fixed service, an outage starting at 8 and ending after restart at 30 preserves the first completion, fails arrivals at 10 and 20, and admits at 30. The probe fixture excludes at 20 and restores eligibility at 60. The interrupted 25 ms job starts again at 30 and acknowledges at 55. The SQL fixture reduces slots below active occupancy and checks starts at 0, 5, 17 and 20. A scale decision at 5 starts at 10, drains at 25 and removes at 30. Two full service bins after restoration at 30 confirm at 50. Shortening duration to 49 leaves recovery undefined.

The matrix runs one event at a time over a faulted commerce graph at five values each for pending, event, sample, live request and operation limits. It checks nonnegative stocks, publication balance, pending and operation bounds, global identity equations and warm-up reconciliation. These checks complement independent starts and end counts. Further cases force simultaneous startup and outage, exhaustion during recovery, duplicate schedule rejection, cache coalescing through flush, breaker probes, failed routes, cancellation, replay and observational invariance.

Control markers are distinct from normal response trace entries. A failed first breaker assertion had selected replies named open as transitions. Actual transition markers are now emitted at the state change. The first degraded-time fixture unintentionally put every failure in a separate bin from successful work. Its 30 ms no-success expectation remains tested. A second fixture puts a pre-outage operation completion inside the failed interval to distinguish mixed service from total loss.

## Reproduction

After building, run the following at the workspace root.

```powershell
node_modules\.bin\vitest.cmd run tests/chaos --coverage --coverage.include=packages/simulation-engine/src/infrastructure.ts --coverage.include=packages/simulation-engine/src/distributed.ts --coverage.reportsDirectory=coverage/chaos
node scripts/chaos-mutations.mjs
node scripts/chaos.mjs
node scripts/chaos-browser.mjs
node benchmarks/chaos.mjs
```

The [mutants](evidence/mutations.json) use Vitest transforms isolated to the child process. The harness requires a successful transform, a nonzero test exit and at least one named failed assertion. The coverage denominator includes distributed dispatch code shared with earlier milestones. The counterfactuals in [raw suites](evidence/suites.json) retain replication summaries and config. Use each suite in the browser to regenerate first-seed timeline details.

The benchmark and optional benchmarks/chaos-control.mjs comparison use a copy of the checkpoint's compiled engine under coverage/p5base/packages/simulation-engine/dist. Save this directory from the Phase 4 build before building Phase 5. The direct benchmark without it omits the prior-engine parity comparison. The control script requires the copy. Run with --long to alternate 360-second workloads. Both compare on identical input, on the same machine. Keep competing verification jobs separate when timing.
