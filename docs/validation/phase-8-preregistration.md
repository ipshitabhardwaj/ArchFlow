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

---

## Addendum A (2026-12-28, before any end-to-end comparison was run)

First isolated component measurement (owner's Windows machine, Docker Desktop, i7-12650H, results file
`validation/results/components-1798452728580.json`, 2,483 requests at 20 requests/s, cache off) and the decisions it forces.
Nothing below uses an end-to-end comparison result; none exists yet.

1. **Measured service times.** Application: mean 2.66 ms, CV 1.12, P95 5.1 ms. Database portion (included in the application
   figure): mean 2.26 ms, CV 1.27. Kolmogorov-Smirnov distance to an exponential fit 0.19, to a lognormal fit 0.10. By the
   section 3 rule (both above 0.1 means `empirical`) the family is **empirical**, although lognormal is a near miss
   (0.1025 against the 0.1 threshold). The distribution is not exponential.
2. **Model limitation (missing mechanism, registered now).** `distributed-v2` supports only `fixed` and `exponential` service
   times (`packages/contracts/src/distributed.ts`). It cannot express the measured family. Decision: E1 to E3 are run with
   `exponential` at the measured mean (its CV of 1 is the closest supported value to the measured 1.1 to 1.3), and every
   discrepancy attributable to the shape of the service-time distribution is classified **missing mechanism** and tracked
   rather than fixed in passing. Adding lognormal or empirical service times is a possible later engine change; it would be
   its own commit, with a recorded reason, and all train and holdout comparisons would be re-run from scratch (section 8).
3. **Application and database are not additive in the model.** The database time is part of the application's measured time
   (the application waits for it). In ArchFlow they are separate nodes in series; the application node's own service time
   is therefore (application time minus database time) = about 0.4 ms, and the database node carries about 2.26 ms.
4. **Transport overhead is real and must be measured separately.** At 20 requests/s the client sees a mean of 16.4 ms (P50
   16.0 ms, P95 28.2 ms) while the application's own service time is 2.7 ms: about 13.7 ms is not in the application. It
   comes from the load generator on the Windows host, Docker Desktop's network path, the proxy and HTTP handling, none of
   which are in the model unless given as link delay. The link delay parameter is taken from an isolated round-trip
   measurement through the same path to an endpoint that does no work (`/healthz`), added to the `components` command; it is
   **not** taken by subtracting from the end-to-end numbers. Until that measurement exists no comparison is run.
5. **Placement of the load generator.** It runs on the same machine as the stack, so it competes for CPU. This is accepted for
   a first single-machine run and will be stated in the report; the stack's CPU limits (1 CPU for the application and for the
   database, 0.5 for the proxy) and the machine's 16 logical cores make heavy contention unlikely at the loads below 130% of
   the estimated capacity, but it is not excluded.

---

## Addendum B (2026-12-28, still before any end-to-end comparison or any simulator prediction was produced)

1. **Predicted discrepancy, registered in advance.** In `distributed-v2` an `app` node releases its worker slot when its own
   service time ends and only then sends the request downstream (`Distributed.serve` releases, `next()` follows). The real
   application holds a worker for the whole request, including the database call. For a synchronous app over a database this
   means the model **overestimates capacity**: with 8 workers, 8 connections, 0.33 ms of application time and 2.21 ms of
   database time, the model's bottleneck is the database (8 / 2.21 ms = 3,620 requests/s) while the real worker pool saturates
   at 8 / 2.54 ms = 3,150 requests/s, a 15% gap that exceeds the 10% saturation tolerance. Classification if it appears:
   **missing mechanism** ("slot held across a synchronous downstream call"). It is not patched in this phase.
2. **Two model variants, both registered now, reported side by side.** _Structural_ (primary): source, `app` (own time) and
   `sql` as separate nodes, as a user of the tool would draw the architecture. _Collapsed_ (secondary, an explicit
   workaround): a single `app` node whose service time is the full measured application time, which reproduces slot holding
   at the cost of not modelling the database as a component. Neither variant may be changed after the first prediction is
   committed.
3. **Link delay.** An edge delays only the forward delivery (`Distributed.travel`); the reply is not delayed. The measured
   round-trip transport mean (`transportRoundTripMs.mean` from the components file) is therefore used as the delay of the
   source-to-application edge. Transport jitter (measured P95 about 25 ms against a mean of 14 ms) is not modelled because
   link delay is fixed; a discrepancy in latency percentiles caused by it is a **missing mechanism** ("variable link delay").
4. **Generator and proxy ceiling.** A first estimate of the real capacity at 8 workers (3,150 requests/s) is likely above what
   a single Node load generator and a 0.5-CPU proxy on Docker Desktop can sustain, which would make the measured saturation
   point an artefact of the generator. To keep the application the bottleneck the following are fixed **before** E1:
   `WORKERS=2`, `DB_POOL=2`, `QUEUE=32` (estimated capacity about 800 requests/s); the component measurement is **repeated
   at exactly this configuration** and is the source of all E1 to E3 parameters; and a transport probe
   (`node experiments.mjs probe`) must pass at twice the highest E1 rate, otherwise E1 is not run.
5. **E3 sizes changed accordingly** (still before data): worker pool 1, 2 and 4 workers with `DB_POOL` equal to `WORKERS`.
6. **Simulator predictions are committed before measurements.** For E1 the predictions of both variants (30 seeds per rate)
   are generated from the components file by `validation/model/e1.mjs` and committed in a commit that precedes the commit
   containing the measured E1 results.

## Addendum C (written before any E1 measurement or prediction exists)

Facts, from committed evidence:

- At the E1 configuration (2 workers, `DB_POOL=2`, `QUEUE=32`) the components run `components-1798455923788.json` gives an app mean of 2.22 ms, so the real capacity is about 2 / 2.22 ms = 900 requests/s. The highest E1 load (130% of capacity) is about 1,170/s, and Addendum B item 4 requires the transport probe to pass at twice that, about 2,340/s.
- The transport probe passed at 1000, 1500 and 2000/s (`probe-1798456586502`, `-606691`, `-632415`: 0 errors, 0 timeouts, P99 31 / 43 / 48 ms). At 2200/s it failed completely: 0 of 32,724 requests completed within 10 s (`probe-1798454253805`). The cause of that collapse is not diagnosed: the load generator, the proxy at 0.5 CPU and Windows socket limits are all candidates. It was not re-run, and the failure stays on record.
- Therefore the registered condition (pass at about 2,340/s) is not met, and no data has been taken that would justify relaxing it.

Decision: the rule is kept and the experiment is made smaller. E1 runs at `WORKERS=1`, `DB_POOL=1`, `QUEUE=32`. Expected capacity is about 450/s, the highest E1 rate about 585/s and the required probe rate about 1,170/s, which is inside the range that has passed (1,500 and 2,000/s). Components are re-measured at exactly this configuration, and they are the only parameter source. The structural and collapsed model variants, tolerances, seeds and every other rule are unchanged.

Consequences recorded in advance:

1. With one worker, E1 does not test multi-worker queueing (M/M/c behaviour). That is left to E3, which has its own capacity and probe requirement (4 workers needs a probe at about 2 × 1.3 × 1,800 = 4,680/s, which this generator has not shown it can reach; E3's 4-worker condition may therefore be dropped or need a multi-process generator, decided in a later addendum before E3 data).
2. The predicted slot-holding discrepancy of Addendum B applies equally at one worker.

## Addendum D (written after E1 and before any further measurement)

Why: E1 was not reproduced (`docs/validation/phase-8-e1-report.md`). The reference service delivered 130% of the capacity estimated from a
component measurement taken at 20 requests/s, and its median latency fell as load rose. The leading hypothesis is that the service time
is not load-independent. It is a hypothesis, not a finding. This addendum registers how it will be tested and what will be done with
the answer, before any such measurement exists.

1. **Load-dependence check.** `node experiments.mjs loadcurve` measures the isolated component times (application service time and
   database time, as in `components`) at 20, 100, 200, 300, 400 and 500 requests/s and then again at 20, in one session at the E1
   configuration (1 worker, `DB_POOL=1`, `QUEUE=32`). Each run is 40 s and the earliest 25% of the samples are dropped as warm-up. The
   final repeat at 20/s exposes drift with time of day or machine state.
2. **Decision rule.** The service time is called load-dependent if the mean application time at any rate differs from the mean at the
   first 20/s run by more than 10% (the saturation tolerance) **and** the two 20/s runs agree within 10% of each other. If the two
   20/s runs disagree by more than 10%, the check is inconclusive (drift) and nothing is concluded about load dependence.
3. **If load-dependent: E1b.** E1 is repeated as a new experiment, never as a re-fit. For each offered rate the model takes the service
   times measured at the nearest measured rate in `loadcurve` (still an isolated component measurement, never the end-to-end result).
   Predictions are committed before the measurement; tolerances, seeds and variants are unchanged. E1 and E1b are reported side by side.
4. **If not load-dependent or inconclusive:** the discrepancy is classified as unexplained noise or a missing mechanism, E1b is not run,
   and the result stands as a negative one.
5. E2 to E7 keep their registered designs but take their parameters at the load they are run at (item 3), not at 20/s. No E2 to E7
   prediction is committed until this check is done.

## Addendum E (written after the first `loadcurve` run and before any further measurement)

Result of the first `loadcurve` (`validation/results/loadcurve-1798478091878.json`), application time mean, 1 worker:

| Offered rate | 20/s (first) | 100/s | 200/s | 300/s | 400/s | 500/s | 20/s (last) |
| ------------ | ------------ | ----- | ----- | ----- | ----- | ----- | ----------- |
| App mean, ms | 1.371        | 1.552 | 1.285 | 1.281 | 1.001 | 0.960 | 1.543       |

Applying the Addendum D rule as written: the two 20/s runs differ by 12.5%, which is above 10%, so **the check is inconclusive** (drift). Nothing
is concluded about load dependence from this run, and E1b is not authorised by it.

Observations recorded without drawing a conclusion from them: the means fall with load (the 400 and 500/s values are 27 to 30% below the first
20/s value, about twice the 12.5% drift seen between the two 20/s runs), but the highest rate is also the one furthest from the first 20/s run
in time. More important, the same 20/s load measured **2.99 ms** at 16:55 local time on the same configuration (`components-1798457136841.json`)
and **1.37 ms** at 22:45. That is a change of more than a factor of two in about six hours at an unchanged load. The 2.99 ms figure was taken minutes
after the stack was rebuilt, so cold-start effects (JIT, connection and cache warm-up, host state) are a third candidate explanation next to
load dependence. All parameter measurements in this study are therefore of unproven stability.

Decision, registered before the next measurement:

1. **Repeat `loadcurve` in a different order** on the same warm stack: `--rates 500,20,400,100,300,200,20`. The Addendum D rule is applied
   unchanged to each session, taking the mean of that session's two 20/s runs as the reference. Load dependence is concluded only if both sessions
   satisfy the rule (both 20/s runs within 10%, and at least one other rate more than 10% from the reference) with the **same sign**.
   If the sessions disagree, or either is inconclusive, no conclusion is drawn and E1b is not run.
2. **If concluded: E1b**, with these registered choices. Rates 100, 300, 500, 700, 800, 900 and 1000 offered requests/s (up to about 115% of the
   exploratory capacity, since the transport probe passed at 2000/s and not above). Parameters per rate from the mean of the two `loadcurve`
   sessions at the nearest measured rate, and the transport mean from the same sessions' 20/s client latency. 5 repetitions of 150 s with the same
   tolerances, seeds and variants. A repetition in which every request times out is a measurement-rig failure (three have been seen:
   the 2200/s probe, 700/s repetition 1 and 900/s repetition 2 of the exploratory run), is reported, excluded from means and rerun once.
3. **Predictions for E1b are committed before E1b is measured**, and E1b is reported next to E1.
4. If not concluded, the study states that the isolated component times of this reference system were not stable enough on this machine to
   calibrate the model, and E2 to E7 are not run with parameters from isolated measurement on this machine.

## Addendum F (result of the reordered `loadcurve`, applying Addendum E as written)

`validation/results/loadcurve-1798478920008.json`, order 500, 20, 400, 100, 300, 200, 20 (application mean, ms): 0.917, 2.118, 1.557, 2.169, 1.504, 1.795,
2.445. The two 20/s runs differ by 15.4%, above the 10% limit, so **this session is also inconclusive**. Neither session satisfies the rule, so
**load dependence is not concluded, E1b is not run, and item 4 of Addendum E applies**: the isolated component times of this reference system were not
stable enough on this machine to calibrate the model, and E2 to E7 are not run with parameters from isolated measurement here.

Recorded without changing the decision: in both sessions, run in different orders, the mean falls with offered rate (2.1 to 2.4 ms near 20/s,
about 0.9 ms at 500/s), and the 20/s means moved by 12 to 15% inside a session and by up to 54% between sessions. Both effects exist; the registered
design cannot separate them on this machine.
