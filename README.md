# ArchFlow

## Phase 5 resilience studies

After `corepack pnpm check`, run `corepack pnpm dev`. Open **Experiments**, choose **Scaled pool**, enable **Fault injection** and add an outage. Run and inspect **Resilience**. The preset suites include app failover, flash scaling and compound commerce disruptions. All events are virtual and local.

Read the [Phase 5 report](docs/phase-5-report.md), [fault contract](docs/chaos/fault-models.md), [measurement definitions](docs/chaos/metrics.md) and [scope](docs/chaos/limitations.md). Regenerate the headless evidence with `node scripts/chaos.mjs` and the installed-Chrome evidence with `node scripts/chaos-browser.mjs`.

## Phase 4 experiments

Run `corepack pnpm dev` and choose **Experiments** from either studio. Open the [local workspace](http://127.0.0.1:5173/?lab) and run **Traffic envelope** to inspect the tested capacity interval. Use **Commerce** for the cost frontier and nested traces. Configurations and stopped trials stay in this browser origin. Export before clearing local data.

Read the [engineering report](docs/phase-4-report.md), [walkthrough](docs/ui/user-guide.md), [statistical definitions](docs/experiments/statistics.md) and [limitations](docs/experiments/architecture.md). After `corepack pnpm check`, run `node scripts/experiments.mjs` and then `node scripts/experiment-browser.mjs` with installed Chrome to regenerate local evidence.

Design. Simulate. Break. Optimize.

ArchFlow turns versioned serial service architectures into repeatable queueing experiments. The headless TypeScript kernel executes traffic through finite application and SQL pools, records observed latency and occupancy, and retains bounded traces. A simulation cannot guarantee real infrastructure performance.

## Architecture studio

After local verification run `corepack pnpm dev` and open http://127.0.0.1:5173. Pick Database overload, run, inspect the SQL queue, then change the pool from two to eight and rerun. Projects autosave to this browser origin. Export a project to keep layout and labels across origins.

Use `corepack pnpm build` for apps/web/dist, `corepack pnpm preview` for loopback production preview and `corepack pnpm e2e` after building for the separate installed-Chrome suite. This last command refreshes screenshots and timing data in docs/ui/evidence. On Windows use corepack.cmd.

See the [studio guide](docs/ui/user-guide.md), [frontend design](docs/architecture/frontend.md) and [Phase 2 evidence](docs/phase-2-report.md).

## Local verification

Use Node 22.20.0 with Corepack and pnpm 10.28.2. From the repository root run

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm check
```

With pnpm available directly, use `pnpm install --frozen-lockfile` and `pnpm check`. The check builds the shared packages and studio before resolving workspace declaration imports, checks strict types and schema drift, runs Vitest, replays both demos, runs the analytical suite and checks formatting. After intentional schema changes run `pnpm schemas` and review the diff.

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

No backend, multiplayer, AI or deployment services are included at this gate. No API key or database is required.

## Distributed infrastructure studio

After setup, open **Distributed** from the top bar or visit http://127.0.0.1:5173/?distributed. Choose a scenario, press Run and inspect Stations or Trace. Click a component to edit it. Select Experiment for segments, root policies and budgets. Select Custom graph to build from one source. Connect with handles or inspector menus. Arrange recomputes positions. Use Undo and Redo for committed edits. Project saves layout and Manifest exports an executable graph. The distributed editor autosaves one draft per origin independently of serial projects. Export before switching examples if you need multiple copies.

See the [Phase 3 review](docs/phase-3-report.md), [models](docs/simulation/component-models.md) and [schema](docs/architecture/schema.md). The full check now includes tandem and historical replay. After building, run `node scripts/studio.mjs` and `node scripts/distributed-browser.mjs` sequentially with Chrome installed. They now write beneath docs/distributed. Earlier audit and studio evidence stays unchanged.

## Collaboration (Phase 6)

Optional shared projects at `/?collab`; local mode is unchanged. See `docs/collab/README.md`. `pnpm verify` runs every stage and
reports blocked ones explicitly.

## License

ArchFlow is released under the [MIT License](LICENSE) (OSI-approved). Copyright (c) 2026 Ipshita Bhardwaj.
