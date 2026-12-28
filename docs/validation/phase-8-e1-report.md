# Phase 8, E1 (load sweep): result

Status: **not reproduced** beyond the trivial regime. This is a negative result and is published as such.

Inputs, all committed: predictions `validation/results/e1-predictions.json` (commit `cbeeca6`, before any measured E1 data), measurements
`validation/results/e1-1798464992466.json`, comparison `validation/results/e1-comparison.json` produced by
`node validation/model/compare-e1.mjs`. Configuration: 1 worker, `DB_POOL=1`, `QUEUE=32`, one machine (i7-12650H, Docker Desktop on Windows, load
generator on the same machine), 5 repetitions of 150 s (30 s warm-up) per rate against 30 simulator seeds. Tolerances are those in
section 6 of the pre-registration. The engine was not changed.

## Result against the registered criteria

| Metric                      | Structural variant                                | Collapsed variant                      |
| --------------------------- | ------------------------------------------------- | -------------------------------------- |
| Throughput (within 5%)      | 9 of 10 rates agree; fails at 435/s (10.8% off)   | 9 of 10; fails at 435/s (23.1% off)    |
| P50 (within 15%)            | **0 of 10**                                       | **0 of 10**                            |
| P95 (within 25%)            | 6 of 10                                           | 4 of 10                                |
| Rejection (within 2 points)| 10 of 10                                          | 8 of 10                                |
| Saturation point (within 10%)| **fails**: simulated 335/s, measured none observed | **fails**: simulated 301/s, none observed |

The throughput agreement at 67 to 335/s is not evidence of anything: below saturation both the system and the model deliver the offered load, so
the two agree by construction.

## What was measured that the model does not do

1. **The reference system did not saturate.** At 435/s (130% of the capacity estimated from the isolated component measurement, 335/s) it still
   delivered 434.6/s with no rejections and a P95 of 38 ms. Its true capacity is therefore above 435/s, at least 30% above the value derived
   from the measured service time (2.99 ms at 1 worker). Both variants predicted saturation between 301 and 388/s.
2. **Median latency falls as load rises** in the real system (14.0 ms at 67/s down to about 8.6 to 13.7 ms between 167 and 335/s), while the
   simulator's median rises with utilisation. The sign of the change disagrees.
3. P95 is flat at about 28 ms up to 234/s, drops to about 24 ms at 268/s, then rises to 43 ms at 335/s.

## Classification (provisional; the causes below are hypotheses, not findings)

- **Parameter or measurement artefact, probable.** The service time came from a run at 20 requests/s. If the real service time depends on load
  (idle CPU states, cold connections, JIT, DB wake-ups), a value measured at 20/s overstates the service time at 300 to 435/s. The falling
  median is consistent with this but does not prove it. It is a violation of the assumption the whole method rests on (service time is
  load-independent) and is recorded as such.
- **Missing mechanism, certain.** The engine supports only fixed and exponential service times, and the measured distribution is neither
  (CV about 1.06 with a heavier tail; family rule result "empirical"). Transport jitter is not modelled either.
- The slot-holding discrepancy registered in Addendum B could not be tested, because the real system never reached saturation.

No claim is made about which of these causes dominates.

## Consequences for what ArchFlow may claim

Verified here: at one worker and utilisation up to about 70%, the simulator reproduces throughput (trivially) and the P95 within 25% for
the structural variant. Not verified: median latency, the saturation point, and anything above saturation. Documentation and UI text must not
state that the simulator predicts the saturation point of a real service until a load-dependent service-time check has been done.

## Next steps (not yet done)

1. An **exploratory** extension, explicitly outside the registered design and reported as such: offer 500 to 900/s to find where the real
   system saturates. The transport probe passed at 1,500 and 2,000/s, which covers twice 900/s.
2. A load-dependence check of the service time: measure the component times at several offered rates inside the same run.
3. Only if the second check explains the discrepancy: repeat E1 with parameters taken from a load-dependent measurement, registered as a new
   experiment, never as a re-fit of this one.
4. E2 to E7 are not started. A second-machine run has not been done, so everything above is single-machine evidence.
