# Health and routing

One optional policy applies to all balance backend links. A deterministic probe at positive multiples of interval checks whether a backend node is actually in outage or restart. It does not ping edges or infer failure from slowness. An outage observed for failures consecutive ticks excludes the backend, with eligibility returning after passes consecutive healthy ticks. Opposite samples reset the streak. Outages entirely between ticks may be missed. With probes disabled the router keeps all configured destinations.

The router filters the candidate set for round-robin, weighted, random, least-active and hash routing. Existing reservations release through the original callback. If every backend is excluded a new call returns failure without claiming a reservation. SQL replica selection is separate.

An excluded or eligible transition stores the tick and elapsed ms since the relevant physical change. Exposed counts selections of actually unavailable destinations before exclusion. Diverted counts healthy selections made with at least one excluded alternative. It is a routing observation. A single trace does not tell which destination a counterfactual policy would have selected. Route totals use the existing post-warm-up counter. The dedicated health counters cover the full run.
