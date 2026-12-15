# ArchFlow

Design. Simulate. Break. Optimize.

ArchFlow turns versioned serial service architectures into repeatable queueing experiments. The headless TypeScript kernel executes traffic through finite application and SQL pools, records observed latency and occupancy, and retains bounded traces. A simulation cannot guarantee real infrastructure performance.

## Local verification

Use Node 22.20.0 with Corepack and pnpm 10.28.2. From the repository root run

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm check
```

With pnpm available directly, use `pnpm install --frozen-lockfile` and `pnpm check`. The check builds both packages before resolving workspace declaration imports, checks strict types and schema drift, runs Vitest, replays both demos, runs the analytical suite and checks formatting. After intentional schema changes run `pnpm schemas` and review the diff.

## Headless experiments

Run from the root after the build. The two demos emit JSON to stdout and assert conservation and replay. The last two commands regenerate measurement files locally.

```sh
node scripts/demo.mjs
node scripts/demo.mjs overload
node scripts/analytical.mjs
node benchmarks/run.mjs
```

The [example](examples/manifest.json) offers 120 requests/s on average to four workers and two SQL connections. The [overload](examples/overload.json) increases this to 360 and raises the event budget. On seed 42, SQL mean waiting depth rises from 1.72 to 19.25 of 20. The overload case rejects 9701 visits during the 50-second measurement window. To test a mitigation, hold the overload workload and seed fixed and vary the connection count.

Across 60 steady-state runs, 48 aggregate checks passed. The local million-event workload processed 1,199,980 scheduled events in a median 887 ms on an i7-12650H. See [full comparisons](docs/simulation/comparison.md), [method and amendment](docs/simulation/validation.md), [benchmark measurements](docs/benchmarks/results.json) and [benchmark protocol](docs/benchmarks/method.md). Results depend on hardware, runtime and configuration.

## Engineering references

- [Phase 1.5 reliability audit, fixes and reproduction commands](docs/audits/phase-1-reliability.md). The original measurements below describe 0.1.0. Use the [performance review](docs/audits/performance-review.md) for 0.1.1.

- [Phase 1 implementation report and acceptance matrix](docs/phase-1-report.md)

- [Architecture and trust boundary](docs/architecture/overview.md) and [input reference](docs/architecture/schema.md)
- [Simulation specification and analytical checks](docs/simulation/semantics.md)
- [Engine API](docs/architecture/engine.md), [metrics](docs/simulation/metrics.md), [queueing](docs/simulation/queueing.md) and [limitations](docs/simulation/limitations.md)
- [Contract decisions](docs/adr/001-contracts.md) and [execution trade-offs](docs/adr/002-execution.md)
- [Milestone criteria](IMPLEMENTATION_PLAN.md) and [verification record](PROGRESS.md)

No browser, backend, multiplayer, AI or deployment services are included at this gate. No API key or database is required.
