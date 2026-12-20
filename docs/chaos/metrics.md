# Measurements

Bins start at warm-up and end on a regular virtual-time grid, the horizon or incident boundaries. They are half-open. Counts are differences of cumulative counters. Rates use actual bin duration, including split intervals. The first replication retains synchronized endpoint gauges, up to 200 bins and a 512-marker prefix. Dropped markers are counted. Other seeds keep summary values. Separate Phase 4 chart spacing does not alter these measurements.

| Field                                  | Computation                                                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Onset, detection, restart, restoration | Executed transition times in virtual ms. A missing event has no timestamp.                                                                  |
| Availability                           | Fraction of observation time meeting both interval targets. Undefined for incomplete runs or any unknown interval. No annual extrapolation. |
| Violation ms                           | Duration of failed bins. Degraded ms is the subset with positive throughput. No-success breach ms is the remaining failed duration.         |
| Empty bin                              | Fails a positive throughput minimum. Otherwise success fraction is undefined and duration counts as unknown.                                |
| Disrupted throughput                   | Successful logical exits per second over the observed union of active incidents including delayed restart. Overlap counts once.             |
| Lost                                   | Failed, rejected and timed-out logical exits during that union. Censored roots remain separate.                                             |
| Retries and timeouts                   | Counts in each interval. Attempts per root and operations per root use corresponding observation totals. Job redeliveries are separate.     |
| Peak waiting and jobs                  | Maximum summed waiting depth and maximum accepted minus acknowledged minus dead jobs at event boundaries over the full run.                 |
| Queue, breaker, capacity and routing   | End-of-bin state before right-edge events. Route totals are cumulative since warm-up.                                                       |
| Cost and saturation                    | Full-run scaling integrals described in [autoscaling](autoscaling.md).                                                                      |

Means and Student t intervals use completed independent replications as described in [Phase 4 statistics](../experiments/statistics.md). A missing recovery excludes that seed from the delay mean. Always inspect valid counts and censored outcomes. Paired differences require shared seeds and matching workload, observation and recovery criteria. The UI warns on schedule differences. A shared seed can align arrivals without pairing every operation.
