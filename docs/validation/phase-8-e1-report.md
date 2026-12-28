# Phase 8, E1 (load sweep): result

Status: **not reproduced** beyond the trivial regime. This is a negative result and is published as such.

Inputs, all committed: predictions `validation/results/e1-predictions.json` (commit `cbeeca6`, before any measured E1 data), measurements
`validation/results/e1-1798464992466.json`, comparison `validation/results/e1-comparison.json` produced by
`node validation/model/compare-e1.mjs`. Configuration: 1 worker, `DB_POOL=1`, `QUEUE=32`, one machine (i7-12650H, Docker Desktop on Windows, load
generator on the same machine), 5 repetitions of 150 s (30 s warm-up) per rate against 30 simulator seeds. Tolerances are those in
section 6 of the pre-registration. The engine was not changed.

## Result against the registered criteria

| Metric                        | Structural variant                                 | Collapsed variant                         |
| ----------------------------- | -------------------------------------------------- | ----------------------------------------- |
| Throughput (within 5%)        | 9 of 10 rates agree; fails at 435/s (10.8% off)    | 9 of 10; fails at 435/s (23.1% off)       |
| P50 (within 15%)              | **0 of 10**                                        | **0 of 10**                               |
| P95 (within 25%)              | 6 of 10                                            | 4 of 10                                   |
| Rejection (within 2 points)   | 10 of 10                                           | 8 of 10                                   |
| Saturation point (within 10%) | **fails**: simulated 335/s, measured none observed | **fails**: simulated 301/s, none observed |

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

## Repeat run (unplanned; same configuration, same seeds, same stack, hours later)

A second full E1 sweep happened by accident: the command line contained an unsupported `--rates` flag that the driver silently ignored, so the
registered sweep ran again (`validation/results/e1-1798472678395.json`, comparison in `e1-comparison-repeat.json`). It is reported as a repeat
and is not swapped for the first run. The driver now supports `--rates`, and a run that uses it is labelled exploratory in its own file.

Against the same committed predictions the repeat gives the same count of agreements (throughput 9 of 10, P50 0 of 10, P95 6 of 10 for both
variants; rejection 10 of 10 structural and 8 of 10 collapsed). The two real runs differ from each other as follows:

- **Median latency at the same offered rate differs by up to about 65%** between the runs (at 335/s the five repetitions have P50 13.1 to
  14.3 ms in run 1 and 7.1 to 9.5 ms in run 2). This is larger than the 15% P50 tolerance, so on this machine the P50 criterion cannot
  discriminate between a good and a bad model. The cause of the difference (machine state, CPU frequency, background load, Docker) is not
  identified.
- **A stall at 435/s** in run 2, repetition 1: 400/s delivered, P95 932 ms, 3.3% rejected; the other four repetitions were normal. A similar
  but smaller outlier occurred at 268/s (P95 171 ms, one repetition). Run 1 had no outliers.
- **The "measured saturation point" of 435/s in run 2 is an artefact of that one stall.** The registered definition uses the mean P95 over
  repetitions, which a single outlier moves above 3x the low-load value. Without that repetition the median P95 at 435/s is about 49 ms. It is
  recorded as measured, and it is not evidence that the system saturates at 435/s.

Conclusion for E1: unchanged. The simulator's median and saturation predictions are not reproduced, and the reference system on this machine
is noisier than the tolerances the study registered. A second machine or a quieter host would be needed before any tolerance on P50 can be
judged. The exploratory run to find the real capacity (500 to 900/s) has still not been done.

## Exploratory run at 500 to 900 requests/s (outside the registered design)

`validation/results/e1-1798477450989.json`, labelled exploratory in its own file. Same configuration, same stack, 5 repetitions of 150 s per
rate (the first 30 s are warm-up). It was run to find where the reference service really saturates. No model prediction exists for these
rates and none is compared.

| Offered rate | Repetitions used | Mean delivered/s | Mean rejected | Mean P50 | Mean P95 |
| ------------ | ---------------- | ---------------- | ------------- | -------- | -------- |
| 500/s        | 5 of 5           | 500.0            | 0.03%         | 9.5 ms   | 42.6 ms  |
| 600/s        | 5 of 5           | 599.0            | 0.17%         | 9.7 ms   | 48.3 ms  |
| 700/s        | 4 of 5           | 690.3            | 1.33%         | 11.5 ms  | 45.2 ms  |
| 800/s        | 5 of 5           | 789.2            | 1.30%         | 8.8 ms   | 48.2 ms  |
| 900/s        | 4 of 5           | 866.0            | 3.65%         | 10.9 ms  | 61.1 ms  |

- **The real capacity is about 850 to 900 requests/s**, where delivered throughput stops following the offered load and rejections reach a few
  percent. That is about 2.6 times the 335/s derived from the 20/s component measurement, so the service time at load is far shorter than
  the one measured at 20/s (about 1.1 ms of worker occupancy against the 2.99 ms measured). Whether this is load-dependent service time
  is what `loadcurve` (Addendum D) will test; it has not been run.
- **Two repetitions failed completely** (700/s repetition 1 and 900/s repetition 2): all 84,152 and 108,416 offered requests timed out, with no
  errors and no rejections. They are excluded from the means above and listed here, not hidden. This is the same signature as the failed
  2200/s transport probe, so the load-generation path (generator, proxy or the Docker network on Windows) seems to stall completely at
  times. The cause is not diagnosed. It means the measurement rig itself is not fully reliable at these rates, and a failed repetition is
  not evidence about the service.
- Rejection never exceeded 5% and P95 stayed under 65 ms even at 2.6 times the originally estimated capacity.
