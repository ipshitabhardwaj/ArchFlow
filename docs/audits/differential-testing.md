# Differential and adversarial testing

## Reference simulator

[Reference implementation](../../tests/reference.ts) imports only a contract type. It stores every visit, stable-sorts a list of closures by timestamp, scans visit history for available slots and the oldest waiter, and reconstructs statistics offline by intersecting service and waiting intervals with the observation window. No production heap, instrumentation, queue, transition or randomness code is imported. Complexity is intentionally unsuitable for large runs.

[Comparison](../../tests/differential.test.ts) uses fast-check seed 150042. 1200 generated, 1200 executed, 1200 passed, zero mismatches, no counterexample to shrink. 360 cases experienced loss. Between one and five serial app or SQL stages use 1–4 slots, 0–5 waiting positions, 1–20 ms constant service, 0–8 ms link delay, 1–80 ms horizons and warm-up in [0,horizon). Source rates 50, 100, 125, 200, 250, 500 or 1000 per second give integral timestamps. Tests require exact equality including measured occupancy, which is stronger than the predeclared 1e-10 criterion for this domain.

Compared scheduled pop counts, horizon and pending state, generated/successful/dropped/live roots, delivery and rejection histories, FIFO admissions, starts, waits, service completions, end-to-end durations, both flow rates, exit fractions, latency ranks, mean wait and service, wait probability and station population, utilization and queue integrals. The oracle does not cover stochastic streams, arbitrary floating time, cancellation or quota policy. Those have separate tests.

## Policy sensitivity

Changing only the independent calendar to prefer releases changed the number of drops in 10 of 1200 cases. This counts differences in total loss only. An isolated example offers traffic every 10 ms through a 15 ms link to a single 10 ms slot with no waiting space and horizon 106 ms. Delivery at 25 was scheduled at 10, while release at 25 was scheduled at 15. Insertion priority rejects at 25, 45, 65, 85 and 105. Release priority rejects none. Both conventions are deterministic. Keep insertion priority to preserve serial-v1 replay. Modelers should scrutinize synchronized finite-capacity workloads.

At warm-up 30 ms in the 15 ms service example, root 2 finishes and starts root 3 before root 4 arrives, traverses a zero-delay edge and queues. The one-millisecond window contains one success with full latency 20 ms and an entering population of two. The source cannot emit two distinct roots at exactly the same time in v1. Coincident releases and deliveries, including deliveries at the excluded horizon, are covered separately.

## Atomicity

[Adversarial tests](../../tests/adversarial.test.ts) compare committed state against unrestricted prefixes. Event ceilings below the nominal arrival count are rejected by contract, so those short prefixes are tested with cancellation. Other checks cover pending entries, active roots, successful samples, sub-ULP delays, cancellation and reset. At t=22 ms with service 16 ms and link 6 ms, one root finishes, one waits, a third travels until 26 and a fourth is due at 30. A three-entry heap cannot replace one release by both downstream travel and a restart. Execution stops before releasing the slot. A preliminary zero-delay fixture hit the arrival cap first. Adding transit created the intended overlap without changing the expected stop policy.

## Controlled mutations

Run `node scripts/mutations.mjs`. An isolated Vitest pre-transform replaces one expression in memory. The harness checks that the transform ran and requires an assertion failure, rejecting infrastructure failures. It uses the original 32 engine tests, with bail on failure, then the audit tests for any survivor. Nine variants were caught by the original suite. A tenth, dividing queued admissions by all deliveries, survived until the independent oracle tested a rejection. A dedicated case also checks 4 queued / 5 admitted with 6 arrivals. See [raw mutation evidence](data/mutations.json). No mutation is written to production files. This targeted set is not a general mutation coverage claim.
