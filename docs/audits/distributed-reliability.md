# Phase 4 distributed reliability review

Checkpoint be739927467316add020f95ff313a04fccf09c65. Source under packages/simulation-engine/src. The first nine added cases in tests/distributed-audit.test.ts gave three failures before the fix. Earlier checks passed. Reproduce the minimal inputs by applying the fixture mutations below to scenario(index) and calling new Distributed(g).run().

| ID  | Severity | Site and reproduction                                                             | Observed before correction                                            | Required state and fix in distributed-v2.1                                                                  |
| --- | -------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| D1  | High     | distributed.ts call, queue path, scenario 6 operations=2                          | Publication acknowledged before the worker operation could be created | Check canDispatch before accepting a non-full publication. No fabricated logical success or outstanding job |
| D2  | High     | distributed.ts fan, scenario 11 pending=2                                         | Children counted even though only part of the fork could be scheduled | Reserve room for every branch before transfer. Zero child stock on refusal                                  |
| D3  | Medium   | distributed.ts worker retry, scenario 6 rate=1, operations=3 and worker failure=1 | Redelivery counted without a new operation                            | At the ceiling retain one outstanding job, mark awaitingRetry and count zero redeliveries                   |

The patch preserves v2 manifest compatibility and serial-v1 behavior. The distributed execution identifier changed from distributed-v2.0 to distributed-v2.1. Old evidence remains under docs/distributed. The new engine terminates on a quota and exposes partial work. It does not roll back earlier independent events or drain stale callbacks. Source attempts, child ownership, unfinished operations and accepted jobs are separate stocks. The 120-case matrix spans six graphs, five caps and four bound values. It checks nonnegative stocks, publication balance, pending and attempt bounds and window reconciliation after warm-up. It does not prove every limit path is atomic.

Exact deadline ties favor the scheduled deadline. First-success joins leave slower siblings using resources until release. An expired attempt can still publish a job and a retry can duplicate the side effect. This is modeled behavior without an idempotency guarantee. Tests also exercise coalesced leader failure, cooldown probes, reservation release under every routing policy, cancellation, fresh replay, primary-only writes and live cache entries exactly at expiration. No remaining high-severity correctness issue was confirmed in this scope.

## Scoped V8 measurements

| Stage                                        | Cases | Statements | Branches | Functions |  Lines |
| -------------------------------------------- | ----: | ---------: | -------: | --------: | -----: |
| Before audit                                 |    28 |     89.82% |   88.07% |    89.18% | 91.81% |
| After initial fixes, before observation APIs |    39 |     97.84% |   94.15% |    97.33% | 99.34% |
| Final source including observation APIs      |    42 |     98.07% |   94.49% |    98.73% | 99.57% |

Run from the repository root after building.

```powershell
node_modules\.bin\vitest.cmd run tests/distributed --coverage --coverage.include=packages/simulation-engine/src/distributed.ts --coverage.include=packages/simulation-engine/src/models.ts --coverage.reportsDirectory=coverage/p4final
```

This scope excludes the UI, other kernel files and schema code. The final report counts 510/520 statements, 292/309 branches, 78/79 functions and 466/468 lines. Remaining line gaps include the source context expiration fallback and unsupported node guard in distributed.ts. The defensive unowned-route throw in models.ts has a branch gap. Coverage does not establish statistical validity. See [statistics](../experiments/statistics.md) and the [milestone report](../phase-4-report.md).
