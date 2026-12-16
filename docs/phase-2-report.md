# Phase 2 engineering review

## A. Verdict

Pass for local desktop serial-v1 in the tested Chrome environment. A user can build an experiment, run it in a module Worker, inspect what happened, change capacity and reproduce a result. No known open critical or high-severity issue within this scope. The evidence below is bounded to these tests. This review stops before Phase 3.

## B. Repository and decisions

The initial repository had no commit. Reviewed the untracked tree, ignore rules, staged content and existing measurements before creating local checkpoint `cdd4a62e02d06e4039c525a410b92f3e2a539906`. No remote push. Phase 2 changes remain available for review against that checkpoint. Pre-studio frozen install and check passed with 97 tests. Historical audit and benchmark measurements remain intact.

The new [apps/web](../apps/web) package pins React 19.2.4, React Flow 12.10.1, Vite 8.4.4, Zod 4.3.6, Lucide 0.562.0 and local Inter 5.2.8. Shared strict TypeScript contracts remain authoritative. React hooks manage one experiment, native controls support keyboard use, CSS tokens define the workbench, and SVG plots measured counts. This keeps plotting and state dependencies small. [Frontend architecture](architecture/frontend.md) explains the boundaries.

[Editor logic](../apps/web/src/editor.ts) owns conversion, history and storage. [Studio](../apps/web/src/main.tsx) coordinates [canvas](../apps/web/src/Canvas.tsx), [inspector](../apps/web/src/Inspector.tsx) and [observability](../apps/web/src/Dock.tsx). The only kernel addition is [Simulation.occupancy](../packages/simulation-engine/src/index.ts), a detached read without a percentile sort. No changes to queueing, random streams, schemas or canonical results.

## C. Product walkthrough

Open Standard workload, run and inspect Overview. Choose Database overload, run, select SQL and increase connections from two to eight. The old result is flagged and removed from the canvas until rerun. Compare all three measurements below. For a custom project add a source and stations, connect in order, set delays and choose workload and runtime ceilings. Invalid drafts remain editable. [The guide](ui/user-guide.md) covers keyboard operation, first-N traces, metric populations and recovery. [Project v1](architecture/editor-document.md) separates layout and labels from execution and stores drafts locally.

## D. Worker architecture

[Session hook](../apps/web/src/useRun.ts), [protocol](../apps/web/src/protocol.ts) and [Worker](../apps/web/src/simulation.worker.ts) implement [protocol v1](architecture/worker-protocol.md). A validated snapshot passes through another parse in a fresh module Worker. Session UUIDs, monotonic IDs and Worker identity prevent late updates. The editor locks model changes while live. Fast turns process at most 4,096 events before yielding. Visual turns process one. Progress targets at least 65 ms between sends. Exact statistics and up to 256 traces arrive at inspection boundaries. The UI limits its chart to 360 samples and its event list to 240 observations.

## E. Functional verification

[Playwright runner](../scripts/studio.mjs) exercised real Workers and downloaded the UI exports. [Raw results](ui/evidence/verification.json) include 20 passing grouped checks, zero failures or skips and no uncaught page errors. Development ran standard. Production covered all five presets, pool editing, stale results, a new three-node chain, invalid execution blocking, edge undo and redo, keyboard and pointer movement, manifest invariance, refresh, project and manifest import, invalid import, result export, trace interval focus, pause, one-pop step, resume, cancellation, malformed response recovery, stale packet rejection, rapid reset, resource limits and interaction while running. The instrumentation observes native Workers. Synthetic stale and malformed responses test recovery only.

## F. Numerical verification

Chrome 159.0.8154.59, Node v22.20.0, engine 0.1.1. Each export was checked against a new headless execution of its manifest. Counts below cover the whole experiment. Rates and P95 use measured exits, excluding warm-up. Failures and cancelled roots were zero throughout these completed runs.

| Production input        |  Events | Generated | Completed | Dropped | In flight | Success/s | P95 ms | Drop % | Maximum absolute Node difference |
| ----------------------- | ------: | --------: | --------: | ------: | --------: | --------: | -----: | -----: | -------------------------------: |
| Standard                |   35639 |      7129 |      7123 |       2 |         4 |    118.46 |  88.29 |      0 |                                0 |
| Overload                |   95966 |     21526 |      9867 |   11635 |        24 |    164.06 | 194.46 |  54.18 |                                0 |
| Edited or expanded pool |  107616 |     21526 |     21517 |       0 |         9 |    357.98 |  49.95 |      0 |                                0 |
| Application bottleneck  |   23254 |      7129 |      2998 |    4097 |        34 |     50.02 | 692.65 |  57.77 |                                0 |
| Balanced                |   49898 |      7129 |      7126 |       0 |         3 |    118.48 |  55.20 |      0 |                         2.91e-11 |
| New chain               |   36242 |      7249 |      7246 |       0 |         3 |    121.68 |  84.60 |      0 |                                0 |
| Large                   | 1440051 |    288029 |    287937 |      87 |         5 |    119.97 |  84.00 |   0.03 |                                0 |

Standard lost two roots during warm-up. During overload, SQL measured 100% utilization, 19.25 mean waiting out of 20 and 9,701 rejected visits. The expanded pool measured 54.90% utilization and zero rejections at unchanged traffic and seed. This is a model comparison.

Ten of eleven comparisons matched full SHA-256 fingerprints. Standard replay, including a visual-to-fast switch, matched exactly. The balanced browser hash starts 51e60f7478a3 and Node starts 619d1a21ebbb. The runner checks integral pairs exactly and uses absolute difference ≤ 1e-9 × max(1, |Node|) for floating measurements. The floor protects near-zero values while allowing small accumulated runtime math differences documented in [the earlier audit](audits/browser-compatibility.md). No specific math operation was isolated in this run. Raw hashes are preserved. The digest covers canonical engine results including manifest, excluding display labels, runtime metadata and timing. It is neither a configuration-only key nor proof of authenticity.

## G. Performance

Loopback headless Chrome on Windows. Navigation through rendered graph, two edges and font readiness took 2,023.3 ms in development and 685.2 ms in preview. Raw production asset bytes were 495,935 main JS, 87,254 Worker JS, 30,710 CSS and 48,256 font. Timings are single observations except the explicit replays.

| Run             | Worker ready ms | Terminal ms | Advancing batches ms | Progress messages | 10 ms heartbeats | Max gap ms | Largest packet bytes |
| --------------- | --------------: | ----------: | -------------------: | ----------------: | ---------------: | ---------: | -------------------: |
| Standard        |            94.0 |       209.3 |                 87.8 |                 1 |               14 |       30.5 |                25171 |
| Standard replay |            83.9 |       171.7 |                 68.6 |                 1 |               14 |       26.0 |                22724 |
| Overload        |           149.1 |       465.4 |                202.5 |                 4 |               44 |       27.1 |                27870 |
| Large           |            88.4 |      3591.5 |               1548.2 |                48 |              348 |       33.8 |                28259 |

Ready and terminal times share the Worker construction origin. Terminal includes initialization, yields, aggregation and delivery through the message listener, excluding final React paint. Advancing measures elapsed time inside batches and sampling. Size is a UTF-8 JSON proxy for cloned messages. Instrumentation adds overhead. The large standard variant uses 2,400,000 virtual ms and a three-million event budget. It delivered 13.7 progress updates/s after ready. Opening Components and observing its table while still running took 91.0 ms including automation. Visual-mode cancel send to acknowledgement took 8.2 ms. No claim about frame rate or worst-case cancellation follows. Progress controls canvas recalculation frequency. Very large graphs, repeated exact sorts at step boundaries and maximum trace payloads remain potential costs.

## H. Test evidence

Repository verification ran 114 Vitest tests across 11 files with zero failures and zero skips, including 97 existing and 17 [studio tests](../apps/web/src/studio.test.ts). The new checks cover all five templates, configuration identity, history, incomplete drafts, contract and storage failures, detached occupancy, packet handling, sampling bounds, metrics and trace selection. The first draft test caught a retained schema minimum. The editor now explicitly constructs a zero-to-256 node array while execution retains the original contract. Browser testing caught an unstable trace button name. Its accessible name now stays fixed.

Scoped V8 coverage of editor.ts, protocol.ts and metrics.ts reached 92.26% statements, 83.95% branches, 91.66% functions and 93.03% lines. React and Worker browser coverage was behavioral only. No aggregate application coverage is inferred.

## I. Visual review

Inspected [initial](ui/evidence/initial.png), [standard](ui/evidence/standard.png), [overload](ui/evidence/overload.png), [SQL inspector](ui/evidence/inspector.png), [traces](ui/evidence/traces.png), [invalid draft](ui/evidence/invalid.png), [paused](ui/evidence/paused.png) at 1440×900 and [laptop](ui/evidence/laptop.png) at 1152×720. Widened waterfall timestamps, reduced laptop minimap size, increased locked-control contrast, removed stale routing labels and refit the graph on dock resize. Sidebars scroll to reveal lower settings. See [design rules](ui/design-system.md).

## J. Limitations

- Known constraints include browser storage quotas, one current local session, last-writer-wins tabs, no automatic recovery of interrupted simulations and potentially large exact summary transfers. No unresolved blocking defect was observed.
- Model scope is serial FIFO stations, constant or Poisson traffic, fixed or exponential service and one-way delays. Traces favor early eligible arrivals. Plotted samples omit events. Threshold warnings are descriptive.
- Only installed Chrome was verified. Firefox, WebKit, mobile parity, screen reader combinations and deployed origins remain unverified. Use a secure origin or localhost. No backend, accounts, collaboration, AI, branching, caches, retries or failure injection were added.
- pnpm reports an ignored esbuild install script and Vite warns about React Flow's client directive. Bundling and browser execution succeeded.

## K. Reproduction

Run from repository root in PowerShell with Node 22.20.0, Corepack, pnpm 10.28.2 and installed Chrome. Each verification command below returned 0. The check includes compilation, strict typing, schema drift, tests, deterministic demos, 48 aggregate analytical checks across 60 replicates and formatting. Browser verification regenerates evidence. Historical measurement files are separate.

```powershell
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm check
node scripts/studio.mjs
node_modules\.bin\vitest.cmd run --coverage --coverage.include="apps/web/src/editor.ts" --coverage.include="apps/web/src/protocol.ts" --coverage.include="apps/web/src/metrics.ts" --coverage.reportsDirectory=coverage/phase2
git diff --check
```

Use `corepack.cmd pnpm dev` for development at http://127.0.0.1:5173. For production run `corepack.cmd pnpm build` then `corepack.cmd pnpm preview` at http://127.0.0.1:4173. The e2e script starts its own temporary servers.
