<div align="center">

<img src="docs/assets/banner.svg" alt="ArchFlow: Design. Simulate. Break. Optimize." width="100%">

<br>

[![CI](https://github.com/ipshitabhardwaj/ArchFlow/actions/workflows/check.yml/badge.svg)](https://github.com/ipshitabhardwaj/ArchFlow/actions/workflows/check.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0f766e.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9%20strict-3178c6?logo=typescript&logoColor=white)
![Node](https://img.shields.io/badge/node-22.x-5fa04e?logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![FastAPI](https://img.shields.io/badge/FastAPI-PostgreSQL-009688?logo=fastapi&logoColor=white)

**[Overview](#overview)** ·
**[Screenshots](#screenshots)** ·
**[Quick start](#quick-start)** ·
**[Architecture](#architecture)** ·
**[Verification](#verification)** ·
**[Validation status](#validation-status)** ·
**[Roadmap](#roadmap)** ·
**[Docs](#documentation)** ·
**[License](#license)**

</div>

---

## Overview

ArchFlow turns a system architecture into something you can **run**. You draw services, pools, caches, databases, queues and
circuit breakers on a canvas; a deterministic discrete-event engine then pushes simulated traffic through the graph on virtual
time and reports throughput, latency percentiles, rejections, queue depth, utilisation and per-request traces.

Because every run is seeded, the same design and the same seed give the same result, so a change to a pool size, a timeout or a
retry policy can be tested like code: run it, compare it, replay it.

<img src="docs/assets/how-it-works.svg" alt="Design, simulate, inspect, break it" width="100%">

> **Read this first.** A simulation is a model, not a measurement of your infrastructure. ArchFlow does not claim to predict the
> performance of a real deployment. The first empirical comparison against a real service has been run and it found gaps; see
> [Validation status](#validation-status) for exactly what is and is not established.

### What you can do

| Area            | What it gives you                                                                                                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Design**      | A node-and-edge canvas with a component library (sources, load balancers, rate limiters, app and worker pools, caches, SQL pools, replica routers, queues, breakers), an inspector, minimap and light and dark themes. |
| **Simulate**    | A deterministic engine with finite worker and connection pools, bounded queues, edge delays, routing weights, retries, timeouts and virtual time. Runs replay from a seed.                                             |
| **Inspect**     | Throughput, P50/P95/P99 latency, rejection and timeout rates, queue depth, utilisation, request outcomes and trace waterfalls, in an observability dock.                                                               |
| **Experiment**  | A Lab for load sweeps, capacity planning, variant comparison and replicated runs with explicit statistics.                                                                                                             |
| **Break it**    | Fault injection (outages, with failover and flash-scaling scenarios) and resilience metrics. All events are virtual and local.                                                                                         |
| **Collaborate** | Optional shared projects: real-time editing with presence, role-based sharing, version history, offline edits that sync later, read-only access and verified archives.                                                 |
| **Stay honest** | Schemas shared by editor, engine and API; replay fingerprints; analytical cross-checks against queueing theory; archives that record what was and was not verified.                                                    |

Local mode needs no account, backend or database. Nothing is uploaded unless you opt into collaboration.

### At a glance

| Measure               | Value (counted from the tracked files on 2026-12-29)                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------- |
| Source                | About 16,300 lines of strict TypeScript (non-test) and 2,300 lines of Python                            |
| Automated tests       | 313 unit tests, 39 integration tests, 55 backend tests, a Docker persistence check (29 checks)          |
| Browser acceptance    | A 20-step Chrome suite of collaboration workflows and 16 committed visual baselines (4 sizes, 2 themes) |
| Documentation         | 78 Markdown pages, including ADRs, per-phase reports and a validation report with negative results      |
| Packages and services | Simulation engine, shared contracts, collaboration library, web app, WebSocket service, FastAPI backend |

## Screenshots

<p align="center">
  <img src="docs/assets/demo.gif" alt="Animated demo: the distributed studio idle, a run, then the Stations and Trace tabs of the results dock" width="92%">
</p>
<p align="center"><sub>A run in the distributed studio (dark theme): press Run, the 5,000 ms of virtual time execute at once, then the results dock shows the overview, per-station table and request trace. Recorded from the production build by <code>pnpm demo:gif</code>.</sub></p>

<p align="center">
  <img src="docs/assets/screenshot-results.png" alt="Distributed studio after a run, dark theme, with the results dock open" width="92%">
</p>
<p align="center"><sub>Distributed studio after a run (dark theme): the canvas with live utilisation on each pool, and the results dock below (offered load, success rate, P95, in-flight work, outcomes, utilisation).</sub></p>

<p align="center">
  <img src="docs/assets/screenshot-editor.png" alt="Distributed studio editor, dark theme, with the component library and inspector" width="92%">
</p>
<p align="center"><sub>Editing a load balancer: component library on the left, inspector on the right, minimap and canvas controls.</sub></p>

<p align="center">
  <img src="docs/assets/screenshot-light.png" alt="Distributed studio after a run, light theme" width="92%">
</p>
<p align="center"><sub>The same view in the light theme. Both themes are covered by contrast tests and by the visual baselines.</sub></p>

<p align="center">
  <img src="docs/assets/screenshot-archive.png" alt="Experiment archive drawer after replay verification" width="92%">
</p>
<p align="center"><sub>An experiment archive after "Replay and verify": the browser re-ran the stored manifest and reproduced the stored fingerprint.</sub></p>

<sub>The first three images are the committed visual baselines (`pnpm test:visual`, 1440x900, Windows, Chrome, local mode with no backend). The archive image comes from the collaboration browser suite (`pnpm test:browser`, light theme). All were captured on 2026-12-28 and 2026-12-29.</sub>

## Quick start

Pick the path that fits. Each block below opens like a tab.

<details open>
<summary><b>① Studio only (fastest, no backend)</b></summary>

<br>

**You need:** Node `22.20+` (below 23) and Corepack, which ships with Node. pnpm `10.28.2` is pinned in `package.json`.

<table>
<tr><th>macOS / Linux</th><th>Windows (cmd or PowerShell)</th></tr>
<tr><td>

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

</td><td>

```bat
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm dev
```

</td></tr>
</table>

Open <http://127.0.0.1:5173>.

- **Serial studio** is the default page.
- **Distributed studio:** <http://127.0.0.1:5173/?distributed>
- **Experiments Lab:** <http://127.0.0.1:5173/?lab>

Projects autosave to this browser origin. Use **Project** to export a file and keep a copy across origins.

First run: open **Distributed**, pick a scenario, press **Run**, then click a component and change its pool size and run again.

</details>

<details>
<summary><b>② Full stack with collaboration (Docker)</b></summary>

<br>

**You need:** Docker with Compose, and Python 3 only to generate secrets.

1. Create your environment file and fill in the two blank secrets. `.env` is git-ignored; never commit it.

   macOS / Linux:

   ```sh
   cp .env.example .env
   python3 -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

   Windows (cmd):

   ```bat
   copy .env.example .env
   python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

   Run the generator twice and paste one value each into `POSTGRES_PASSWORD` and `ARCHFLOW_INTERNAL_SECRET`. Compose refuses to
   start while either is blank.

2. Build and start everything. Compose waits for every health check.

   ```sh
   docker compose up --build --wait
   ```

3. Open <http://127.0.0.1:8080>. Collaboration is at <http://127.0.0.1:8080/?collab>: create an account, make a workspace, and
   share a project.

Services: `db` (PostgreSQL), `migrate` (Alembic), `api` (FastAPI), `collab` (Yjs/WebSocket) and `web` (nginx). Ports bind to
`127.0.0.1` only. Data lives in the `pgdata` volume. Stop with `docker compose down`; add `-v` only if you want to delete the data.

> Compose is for local development and verification. It is **not** a production deployment: there is no TLS termination,
> backup drill or external security review ([details](docs/collab/security.md)).

</details>

<details>
<summary><b>③ Develop and test</b></summary>

<br>

```sh
corepack pnpm check            # build, typecheck, schema drift, unit tests, demos, analytical suite, prettier
corepack pnpm test             # unit tests only (Vitest)
corepack pnpm test:backend     # backend tests (needs: pip install -r backend/requirements-dev.txt)
corepack pnpm test:integration # collaboration service integration tests
corepack pnpm build            # production build of apps/web
corepack pnpm preview          # preview the production build on loopback
```

Regenerate the schemas after an intentional contract change with `corepack pnpm schemas` and review the diff. The browser and
persistence suites run against the Compose stack; the exact Windows commands are in [docs/collab/windows.md](docs/collab/windows.md).

`corepack pnpm verify` runs every verification stage and reports blocked ones explicitly (`--list` shows the stages).

</details>

<details>
<summary><b>④ Headless: run the engine without the UI</b></summary>

<br>

After `corepack pnpm build`, from the repository root:

```sh
node scripts/demo.mjs               # baseline example; asserts conservation and replay
node scripts/demo.mjs overload      # overload example
node scripts/analytical.mjs         # engine against queueing-theory results
node benchmarks/run.mjs             # local throughput benchmark
```

The [example](examples/manifest.json) offers 120 requests/s on average to four workers and two SQL connections. The
[overload](examples/overload.json) raises this to 360. On seed 42 the SQL mean waiting depth rises from 1.72 to 19.25 of 20, and
the overload case rejects 9,701 visits in the 50-second measurement window. To test a mitigation, hold the overload workload
and the seed fixed and vary the connection count.

Across 60 steady-state runs, 48 aggregate analytical checks passed. A million-event workload processed 1,199,980 scheduled events in
a median 887 ms on an i7-12650H. Numbers depend on hardware, runtime and configuration; see
[comparisons](docs/simulation/comparison.md), [method](docs/simulation/validation.md) and
[benchmarks](docs/benchmarks/results.json).

</details>

## Architecture

<img src="docs/assets/architecture.svg" alt="Architecture: browser studio, collab service, API, PostgreSQL and nginx" width="100%">

The engine runs in the browser and is deterministic; the server only stores projects and relays collaboration. Only the API
touches the database, and the collaboration service reads and persists through an internal API that nginx never exposes.
Details: [collaboration architecture](docs/collab/architecture.md), [authorization](docs/collab/auth-and-authorization.md),
[conflict semantics](docs/collab/conflict-semantics.md) and [archive trust model](docs/collab/archive-trust-model.md).

### Tech stack

| Layer         | Technology                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------ |
| Language      | TypeScript 5.9 (strict), Python 3                                                          |
| Frontend      | React 19, Vite 8, `@xyflow/react` 12, a design-token theme system                          |
| Contracts     | Zod 4 schemas, exported as JSON Schema in `schemas/` and checked for drift by `pnpm check` |
| Engine        | Pure TypeScript discrete-event kernel (`packages/simulation-engine`)                       |
| Collaboration | Yjs CRDTs; TypeScript `ws` service; IndexedDB replica for offline work                     |
| Backend       | FastAPI, SQLAlchemy, Alembic, PostgreSQL                                                   |
| Tooling       | pnpm workspaces, Vitest, Prettier, Docker Compose, scripted Chrome browser suite           |

### Repository layout

| Path                         | Contents                                                                   |
| ---------------------------- | -------------------------------------------------------------------------- |
| `apps/web`                   | The studio: serial studio, distributed studio, Lab, collaboration screens  |
| `packages/simulation-engine` | The deterministic engine and its analytical checks                         |
| `packages/contracts`         | Zod schemas shared by editor, engine, API and archives                     |
| `packages/collab`            | Yjs document model, editor binding, offline persistence                    |
| `services/collab`            | The WebSocket collaboration service                                        |
| `backend`                    | FastAPI service, migrations, backend tests                                 |
| `schemas`                    | Generated JSON Schemas                                                     |
| `examples`, `benchmarks`     | Runnable example architectures and the benchmark harness                   |
| `validation`                 | Reference system, measurement tooling and committed evidence (see below)   |
| `tests`, `scripts`           | Unit and integration tests; demo, verification and browser scripts         |
| `docs`                       | Specifications, ADRs, phase reports, the engineering guide and the roadmap |

## Verification

The suite is meant to catch regressions in behaviour that people rely on: determinism, replay fingerprints, authorization,
CRDT convergence and archive integrity.

- Unit, backend and integration tests, plus mutation-style harnesses that check the tests fail when the code is broken.
- Analytical checks that compare the engine with closed-form queueing results.
- A scripted Chrome suite of collaboration workflows and a Docker persistence check.
- `corepack pnpm check` is the single local gate; `corepack pnpm verify` runs the wider set.

A pass is only claimed for what was actually run. Windows browser and persistence runs are performed on the author's machine and
recorded in [docs/collab/phase-6-report.md](docs/collab/phase-6-report.md). The [engineering guide](docs/engineering-guide.md)
explains how the pieces fit and how to extend them.

## Validation status

Whether the simulator predicts a real system is the question that matters most, so it is being tested openly. Phase 8 builds a
small reference service (Node, PostgreSQL, nginx in Docker), registers predictions **before** measuring, and compares them
against pre-registered tolerances.

- **Established so far:** at light to moderate load the simulator's throughput and P95 latency track the reference service
  (one worker, up to about 70% utilisation).
- **Not reproduced:** the saturation point and the median latency under load. The reference service did not saturate where the
  model predicted, and its median latency fell as load rose while the model's rose. Run-to-run noise on one machine was larger than
  the median-latency tolerance.
- **Not done:** the other experiments (cache, pool size, dependency slowdown, retries, breaker, backlog), because the isolated component
  timings turned out too unstable on this machine to calibrate from (the same load measured 2.99 ms and 1.37 ms hours apart). Continuing needs
  a quieter dedicated host, a second machine and engine support for load-dependent service times.

The results, including the negative ones, are in the [Phase 8 report](docs/validation/phase-8-report.md), [docs/validation](docs/validation/) and
[`validation/results`](validation/results/). Until the gaps are closed, treat ArchFlow's output as a tool for **comparing designs
against each other**, not as a forecast of production numbers.

## Roadmap

| Phase   | Scope                                                                                                    | Status                                             |
| ------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 0 to 5  | Kernel, studios, distributed execution, experiments, resilience                                          | Done and reviewed                                  |
| 6       | Collaboration                                                                                            | Done within its documented scope                   |
| 7.5     | UI visual acceptance and polish                                                                          | Automated acceptance passes; owner sign-off open   |
| 8       | Empirical validation against a reference system                                                          | Stopped at a documented decision point; incomplete |
| 9 to 13 | OpenTelemetry calibration, regression testing in CI, optimisation, AI investigator, production hardening | Planned; they depend on Phase 8 evidence           |

Objectives, acceptance criteria and non-goals: [docs/ROADMAP.md](docs/ROADMAP.md) and
[docs/roadmap-next-stages.md](docs/roadmap-next-stages.md).

## Documentation

| Topic                 | Start here                                                                                                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Using the studios     | [Studio guide](docs/ui/user-guide.md), [frontend design](docs/architecture/frontend.md)                                                                                                                                           |
| Simulation model      | [Semantics](docs/simulation/semantics.md), [component models](docs/simulation/component-models.md), [metrics](docs/simulation/metrics.md), [queueing](docs/simulation/queueing.md), [limitations](docs/simulation/limitations.md) |
| Experiments and chaos | [Statistics](docs/experiments/statistics.md), [fault models](docs/chaos/fault-models.md), [chaos metrics](docs/chaos/metrics.md), [chaos scope](docs/chaos/limitations.md)                                                        |
| Collaboration         | [Overview](docs/collab/README.md), [operations](docs/collab/operations.md), [security](docs/collab/security.md)                                                                                                                   |
| Engineering           | [Engineering guide](docs/engineering-guide.md), [architecture overview](docs/architecture/overview.md), [engine API](docs/architecture/engine.md), [ADRs](docs/adr/)                                                              |
| Reports               | [Phase 1](docs/phase-1-report.md), [2](docs/phase-2-report.md), [3](docs/phase-3-report.md), [4](docs/phase-4-report.md), [5](docs/phase-5-report.md), [6](docs/collab/phase-6-report.md)                                         |
| Validation            | [Phase 8 report](docs/validation/phase-8-report.md), [pre-registration](docs/validation/phase-8-preregistration.md), [E1 report](docs/validation/phase-8-e1-report.md)                                                            |
| Project records       | [Implementation plan](IMPLEMENTATION_PLAN.md), [progress and verification record](PROGRESS.md)                                                                                                                                    |

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; security reports go through
[SECURITY.md](SECURITY.md).

## License

ArchFlow is released under the [MIT License](LICENSE), an OSI-approved license. Copyright (c) 2026 Ipshita Bhardwaj.
