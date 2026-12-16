# Predeclared validation design

## Amendment before reevaluating the supplemental four-worker cell

The original plan below exceeded both quotas for (4,280). Seed 1 stopped with maxEvents at 2,000,000 pops. A one-stage model needs roughly 3 × 280 × 3900 = 3,276,000 events and 280 × 3600 = 1,008,000 observed latencies. Retain a [reproduction of that stop](quota-stop.json) separately, excluded from inference. Only for this extra cell use λ = 140/s and μ = 50/s per worker. Scaling both rates by 1/2 preserves ρ = 0.7, Erlang C and expected counts in the system and queue. Expected durations double. Sample size falls, so report the new SE. Keep both hard caps, all seeds, durations and every tolerance unchanged. The original Phase 0 cells are unaffected.

## Original plan

Retain all gates in [semantics](semantics.md). Use identical 300 s warm-up, 3600 s measurement, 10 seeds (1–10), service rate 100 per second per worker and limits in every stochastic cell. Test (workers, arrival rate/s) = (1,20), (1,70), (1,90), (2,70), (2,150), (4,280). Each uses one zero-delay FIFO station. No drops or early stops allowed. Reference code is independent of runtime and uses M/M/1 closed forms or Erlang C.

Compare arithmetic replicate means. Keep residence within 5% relative and utilization within 0.01 absolute. Also require relative errors ≤5% for mean wait, mean population, mean queue and probability of waiting. For both Little checks use 3% relative tolerance comparing mean occupancy with mean of per-run products. For system use successful exits/s × exit residence seconds. For waiting room use service starts/s × mean wait seconds including immediate starts. These products count departures from the respective populations. They include pre-window intervals and miss censored tails, unlike the integrals. Long stable runs limit these boundary terms. Standard errors are sample SD divided by √10. Reused seeds across cells are paired, not extra independent replicates.

The hand fixture uses 10 ms spacing, 15 ms service, one worker, one waiting space and horizon 51 ms. Starts 0,15,30,45. Completions 15,30,45. Arrival at 40 is rejected. The waiting room is occupied on [10,15), [20,30), [30,45) and [50,51). Expect depth integral 31 ms and continuous utilization. Exact tests also exercise a delivery tied with an earlier queued release.

## Phase 3

See [predeclared checks](distributed-validation.md) and [measured results](../phase-3-report.md). Existing queueing references remain scoped to serial fixtures. Isolated finite systems use exact schedules and counts. The independent cache oracle consumes actual input keys and reconstructs recency and expiry. It does not validate the random generator. No analytical steady-state inference is made for overloaded or feedback networks.
