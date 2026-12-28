# Phase 8 report: empirical validation against a reference system

**Status: stopped at a documented decision point, not complete.** The registered experiments E2 to E7 were not run. E1 was run and was **not reproduced**
beyond the light-load regime. The calibration check required before further experiments was inconclusive twice, and the pre-registered rule says
to stop there. This report states what is and is not established.

## 1. Question

Does the ArchFlow simulator reproduce the behaviour of a real service, when its parameters come from isolated component measurements and are never
fitted to the end-to-end result? The design, tolerances and rules were written down before any measurement:
[`phase-8-preregistration.md`](phase-8-preregistration.md) (addenda A to F record every change, each written before the data it governs).

## 2. What was built and measured

- **Reference system** (`validation/reference`): Node application with a bounded worker pool, PostgreSQL, nginx, in Docker Compose with CPU limits;
  an open-loop load generator that measures latency from the intended send time; a measurement driver (`experiments.mjs`: `components`, `probe`, `e1`,
  `loadcurve`); and a prediction script (`validation/model/e1.mjs`) and comparison script (`validation/model/compare-e1.mjs`).
- **Evidence** (`validation/results/`, committed byte-exact): component runs at 8, 2 and 1 workers, transport probes, E1 (twice), an exploratory run at
  500 to 900 requests/s, two load curves, the committed predictions and the two comparisons.
- **Machine:** one Windows laptop (i7-12650H, Docker Desktop), load generator on the same machine. Nothing here was run on a second machine.

## 3. Results

| Finding                                                                                                                                                                                     | Evidence                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Up to about 70% of the estimated capacity (1 worker), throughput agrees (trivially, offered load is delivered) and P95 is within 25% for the structural model                               | E1 report                                            |
| Median latency is **not** reproduced at any rate. Real median latency falls as load rises, the model's rises                                                                                | E1 report, both runs                                 |
| The saturation point is **not** reproduced. The real service handled 130% of the estimated capacity (435/s) without saturating, and saturates at about 850 to 900/s, 2.6 times the estimate | E1 report, exploratory run                           |
| Isolated component times are **not stable** on this machine: 2.99 ms (16:55) against 1.37 ms (22:45) at the same load and configuration; 12 to 15% movement inside a session                | `components-1798457136841`, both `loadcurve` files   |
| Whether service time depends on load cannot be decided here: both load curves were inconclusive under the registered rule (Addenda D to F)                                                  | `loadcurve-1798478091878`, `loadcurve-1798478920008` |
| The measurement rig stalls completely at times (3 events: the 2200/s probe, 700/s repetition 1, 900/s repetition 2). Cause not diagnosed                                                    | probe and exploratory run files                      |
| Run-to-run noise of the median latency (up to about 65% between identical sweeps) exceeds the 15% tolerance, so that criterion cannot discriminate on this machine                          | E1 repeat                                            |

## 4. Classification of the discrepancies (provisional)

- **Measurement artefact or unstable parameters (probable).** The parameter that determines capacity, the service time, was measured at 1.37 to 2.99 ms
  at the same load; the capacity implied by the observed saturation (about 1.1 ms of worker occupancy) lies at or below the low end of that range.
  Whether this is cold start, host state, or load dependence cannot be separated by the registered design on this machine.
- **Missing mechanism (certain).** The engine accepts only fixed or exponential service times, the measured times are neither, and edge delay is not variable.
  The predicted slot-holding effect (Addendum B) could not be assessed because the real service saturated far above the model.
- **Parameter error:** not established, and the registered rules forbid fitting parameters to remove it.

## 5. What ArchFlow may claim

Supported by evidence: determinism and replay, agreement with closed-form queueing results (the analytical suite), and, at light to moderate load, the
simulator's throughput and P95 on one reference service on one machine.

Not supported, and not to be claimed: that the simulator predicts the saturation point, the median latency, or any absolute performance number of a real
deployment. The Lab already states that simulations do not predict production; the README and `docs/simulation/limitations.md` now say what the
validation found. Use ArchFlow to **compare designs against each other**, not to forecast production numbers.

## 6. What would be needed to continue

1. A quieter, dedicated Linux host, with the load generator on a different machine, so that machine state and generator limits stop confounding the service.
2. A warm-up protocol and sample timestamps in the reference service, so that cold start can be separated from load dependence.
3. A multi-process generator for rates above about 2,000/s, and the root cause of the full stalls.
4. Engine support for empirical or load-dependent service-time distributions, as a separate, recorded commit with all comparisons re-run.
5. Then E2 to E7 (cache hit ratio, pool size, dependency slowdown, retry and timeout, circuit breaker, queue backlog) and a second-machine repeat of E1.

## 7. Reproducing

```sh
cd validation/reference
npm install
docker compose up --build --wait            # set WORKERS=1 DB_POOL=1 QUEUE=32 first for the E1 configuration
node experiments.mjs probe --rate 1200 --seconds 20       # must print "pass":true
node experiments.mjs components --base http://127.0.0.1:8081 --rate 20 --seconds 120
node ../model/e1.mjs ../results/components-<id>.json --seeds 30 --out ../results/e1-predictions.json   # run from the repository root
node experiments.mjs e1 --base http://127.0.0.1:8081 --service-ms <app mean from components>          # about 2 hours
node ../model/compare-e1.mjs ../results/e1-predictions.json ../results/e1-<id>.json
node experiments.mjs loadcurve --base http://127.0.0.1:8081 [--rates 500,20,400,100,300,200,20]       # about 5 minutes
```

Commit the predictions before running `e1`. Expect different absolute numbers on other hardware; the committed files record the machine they came from.
