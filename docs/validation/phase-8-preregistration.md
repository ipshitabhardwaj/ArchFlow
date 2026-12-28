# Phase 8 pre-registration: simulator versus a real reference system

Status: **registered before any measurement was taken**. This file is committed first; results go in a separate later
commit, and any change to this file after the first measurement must be a new dated section, never an edit in place.
Registered: 2026-12-28. Engine under test: `distributed-v2.1` (commit recorded in the results report).

## 1. Question

How far are ArchFlow's predictions from measurements of a real, small, containerised system, for which behaviours, and
where is the model wrong? The outcome decides what the product may claim (`docs/roadmap-next-stages.md`, Phase 8).

## 2. Reference system (to be built; definition committed with the results)

Load generator (open-loop, constant and Poisson arrivals) -> reverse proxy -> stateless application tier with a bounded
worker pool -> PostgreSQL, plus a cache and a queue with a worker. Container image digests, CPU and memory limits and
the machine fingerprint (CPU model, cores, OS, Docker version) are recorded with every run. Resource limits are fixed
(for example 1 CPU for each tier) so that the model's `slots` map to something countable.

## 3. Model parameters come from isolated component measurements

Before any end-to-end run, each component is measured **alone**:

- service-time distribution (at least 5,000 samples at low load): mean, coefficient of variation, a fitted family
  (exponential, lognormal, or empirical resampling) chosen by a stated goodness-of-fit rule;
- concurrency limit (worker count, pool size) read from configuration, not fitted;
- cache hit ratio measured with the real key distribution; queue ack/redelivery behaviour from configuration.

Parameters are **never fitted to the end-to-end numbers being compared**. Parameter values and the code that produced
them are committed before the end-to-end comparison runs.

## 4. Experiments

| ID  | Condition                                                               | Split   |
| --- | ----------------------------------------------------------------------- | ------- |
| E1  | Load sweep: 10 offered rates from 20% to 130% of the estimated capacity | train   |
| E2  | Cache hit-ratio change: hit ratio 0.2, 0.5, 0.8 at 70% load             | train   |
| E3  | Worker-pool resize: 4, 8, 16 workers at fixed load                      | train   |
| E4  | Dependency slowdown: database service time x2                           | holdout |
| E5  | Retry and timeout configuration under a 10% injected failure rate       | holdout |
| E6  | Circuit breaker trip and recovery under a 30 s outage                   | holdout |
| E7  | Queue backlog: producer rate above worker capacity for 60 s, then drain | holdout |

"Train" experiments may be used to inspect model structure (for example whether the saturation knee is in the right
place). "Holdout" experiments are run once, after the train comparison is finished and the model and parameters are
frozen, and are **not used for any tuning**. Their results are reported whatever they show.

## 5. Procedure

- At least **5 repetitions** per condition on the real system; 3 seeds are not enough for the simulator side, so use
  at least 30 simulator seeds per condition and report the interval.
- Open-loop arrivals, verified for coordinated omission (the generator records intended send time and measures latency
  from it). Warm-up: first 30 s discarded. Steady-state window: 120 s unless stated.
- The simulator side records the manifest, seed list and fingerprint of every run.
- One command re-runs everything on a stated machine class. A second person re-runs at least one experiment on another
  machine; otherwise the report is labelled **single-machine**.

## 6. Metrics and tolerances (written now)

| Metric                                                                  | Agreement criterion                                                                   |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Throughput (successful requests/s)                                      | simulated mean within 5% of the measured mean, or inside the measured 95% interval    |
| Latency P50                                                             | within 15%                                                                            |
| Latency P95                                                             | within 25%                                                                            |
| Latency P99                                                             | **reported only**; no pass/fail (tail latency under contention is expected to differ) |
| Saturation point (offered rate where P95 exceeds 3x its low-load value) | within 10% of the measured rate                                                       |
| Error or rejection fraction                                             | within 2 percentage points                                                            |
| Direction of change in E2 to E7                                         | simulator and system agree in sign for every metric                                   |

A metric "agrees" if its criterion holds for a majority of conditions in the experiment **and** the direction is right.
The report states each result as: reproduced, reproduced only qualitatively, or not reproduced.

## 7. Classification of discrepancies

Every disagreement is classified as one of: **parameter error** (the model is right, the measured input was wrong),
**missing mechanism** (the model cannot express the behaviour; recorded as a tracked item, not patched silently), or
**measurement artefact** (the real measurement is not trustworthy, with the evidence). Expected missing mechanisms,
stated in advance so they cannot be claimed as discoveries later: garbage-collection and scheduler pauses, kernel and
network queueing, connection-setup cost, warm-up of caches inside the database.

## 8. Rules

- No change to the engine to improve agreement unless the change and its reason are recorded as a separate commit and
  every train and holdout comparison is re-run from scratch afterwards.
- Negative results are published as they are.
- The product's documentation and UI claims are changed to match the measured validity envelope.
- Claims are limited to the topologies, hardware and workloads that were measured.

## 9. Not covered

Cloud providers, multi-region, other hardware, workloads outside the table above, automatic calibration (Phase 9).
