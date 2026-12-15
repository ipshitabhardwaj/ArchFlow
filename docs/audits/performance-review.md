# Performance and memory review

## Repeated Phase 1 method

Windows 11 Home Single Language 10.0.26300 x64, i7-12650H, 16 logical processors, 15.71 GiB RAM, 3.59 GiB free at launch, Node 22.20.0. Seed 42 for all workloads. One warm-up then five measured trials per cell. The only change to the original runner selects the output path with --audit. [Original trials](../benchmarks/results.json) and [new trials](data/repeated.json) include configurations and fingerprints.

| Workload   |  Events | Baseline median ms | Audited median ms |  Audit range ms | Events/s | Largest sampled RSS MiB |
| ---------- | ------: | -----------------: | ----------------: | --------------: | -------: | ----------------------: |
| Example    |   35639 |              30.38 |             36.91 |     35.44–68.49 |   965696 |                   52.58 |
| Standard   |  142805 |             114.07 |            131.80 |   127.17–144.68 |  1083535 |                   64.67 |
| Concurrent |  446250 |             580.20 |            633.29 |   551.79–706.38 |   704650 |                  125.68 |
| Saturated  |  301196 |             203.72 |            242.11 |   223.43–387.45 |  1244071 |                  122.53 |
| Million    | 1199980 |             887.39 |           1057.44 | 1018.81–1125.92 |  1134796 |                  146.73 |

All trials ended at the horizon. All five new medians were slower. The million run took about 19.2% longer. This historical comparison lacks randomized interleaving and CPU/load controls. It does not isolate code changes from system variation. No speedup claim or performance pass threshold is inferred.

Original timing starts before construction, covers validation, 10000-pop batches, inspections and RSS sampling, exact summary and copy of 16 traces. It stops before final RSS reading, validation, canonical serialization, digest or disk writes. This is a kernel timing. For a broader total use the independent staged measurements below.

## Increasing state size

[Stress script](../../benchmarks/stress.mjs) uses one process and six cells. Each has one recorded first construction then three measured reset trials with up to 256 traces. Timing includes initialization or reset, 25000-pop batches, inspection, memory sampling, summary, serialization of the canonical result, SHA-256 and detached trace copying. It excludes verification and file writes. Isolated execution counts batch calls with their return inspections. Timing medians are computed separately. Force GC only outside timed runs, including after reset and a turn of the event loop. [All raw samples and timings](data/stress.json).

| Workload        | Median execution / result / total ms | Max pending | Sampled live roots | Max queue | Latency samples | RSS / JS heap / external MiB |
| --------------- | ------------------------------------ | ----------: | -----------------: | --------: | --------------: | ---------------------------- |
| Small           | 33.24 / 0.65 / 36.48                 |          52 |                 50 |         0 |            9950 | 52.22 / 11.11 / 2.13         |
| Medium          | 254.63 / 3.88 / 261.50               |          52 |                 50 |         0 |           99950 | 79.41 / 17.15 / 2.82         |
| Long transit    | 245.47 / 1.03 / 248.93               |       90052 |              90050 |         0 |           19950 | 103.38 / 46.16 / 2.21        |
| Long queue      | 151.61 / 0.18 / 154.31               |           3 |              95000 |     94999 |               0 | 103.61 / 36.79 / 2.05        |
| Two stages      | 319.54 / 14.10 / 338.06              |          11 |                 18 |        20 |           70619 | 97.26 / 24.39 / 2.59         |
| Near sample cap | 2731.15 / 33.59 / 2777.82            |          52 |                 50 |         0 |          999850 | 132.10 / 52.24 / 9.68        |

In the last cell median reset, canonical JSON, hash and trace copy cost 0.043, 2.907, 0.126 and 2.084 ms respectively. Initial construction plus the first execution totaled 3170.5 ms versus 2777.8 ms median for subsequent trials. The first run includes JIT and initial allocations, and setup differs from a reset. Do not attribute that gap exclusively to JIT. Post-reset heap after forced GC was 7.09 MiB in each near-limit trial, and ranged from 7.09 to 7.97 MiB across all measured cells. No progressive retention was visible at this scale. Sampled RSS includes allocator high-water effects and can miss the actual peak. External allocations and array buffers can overlap. Do not sum them.

## Hotspots

A separate CPU profile of the near-limit fixture showed 657 self samples in advance, 137 in garbage collection and 86 in Float64Array.sort. The [five result calls](data/sorting.json) used a temporary sort timer restored in finally. Median sort cost was 28.18 ms within a median summary of 32.14 ms. Poll inspect() for progress. Each result() copies and sorts all observed successful latencies again. No quantile approximation or performance rewrite was introduced.

The scheduler uses O(log P) insertion/removal and retains O(P) pending entries. The FIFO advances a head index and occasionally slices instead of shifting each entry. Terminal roots leave the live map. Traces are bounded by selected roots × stations and copied on read. The observation buffer covers one pop. Reset replaces the private run state. A consumer retaining returned snapshots or serializations can still grow its own memory. Exact samples remain linear up to the hard ceiling, with a second numeric buffer during summary.
