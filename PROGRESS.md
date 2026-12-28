# Progress

## Phase 5 • Simulated resilience • 2026-12-16

Local Phase 4 checkpoint f3347dc. See [report](docs/phase-5-report.md), [contract](docs/chaos/fault-models.md) and [validation](docs/chaos/validation.md). Added opt-in chaos-v1 schedules to packages/contracts, deterministic control and ownership to packages/simulation-engine, and a designer, timeline, seeded suites and export integration under apps/web/src/lab. The review found and corrected pending-budget recovery dispatch and live report aliasing.

The frozen installation and root pnpm check exercise 188 tests, four schema comparisons, 92 analytical checks and 66 historical matches. New evidence includes 1,750 tick-reference cases, eight targeted mutations, 66 executed chaos replications, Chrome checks and 42 checkpoint graph comparisons. Run node scripts/chaos.mjs, node scripts/chaos-browser.mjs and node benchmarks/chaos.mjs after building. The large disruption benchmark processed 1,385,164 events in a median 4.53 s. Timing varies significantly. The prior suites and archived evidence were preserved.

Limitations include one scaling pool, aggregate draining, abstract network delivery, bounded first-seed evidence, censored recovery, short statistical runs and Chrome-only verification. No confirmed outstanding high-severity defect within the tested model. Stop for review before any Phase 6 work.

## Phase 4 • Experiment workbench • 2026-12-16

Phase 3 local checkpoint be73992. See [review and reproduction](docs/phase-4-report.md) and [distributed audit](docs/audits/distributed-reliability.md). Added apps/web/src/lab, engine observation barriers, distributed-v2.1 accounting fixes, tests/distributed-audit.test.ts, scripts/experiments.mjs and scripts/experiment-browser.mjs. Local histories, seeded sweeps, SLOs, paired comparisons, counterfactuals, Pareto analysis and bounded observations are available from either studio.

Frozen installation and root pnpm check cover 167 tests, four schemas, 92 analytical checks and 66 historical comparisons. The separate scoped run measured 99.57% lines and 94.49% branches across distributed.ts and models.ts. Both prior Chrome suites passed. The new Chrome run processed 1,265,694 events in 3556 ms end to end, with no outstanding Workers at the end of the session. The eight Node suites ran 102 replications. Evidence lives under docs/experiments/evidence.

Storage quotas, browser main-thread rendering, prefix sampling and short-horizon inference remain limitations. Chrome desktop was exercised. Other browser and accessibility combinations remain unverified. No high-severity issue remains confirmed. Stop here for review before any next milestone.

## Phase 3 • Distributed execution • 2026-12-16

Phase 2 checkpoint 2bc8592. See the [engineering report](docs/phase-3-report.md) for commands, measured results, corrections and limitations. Added distributed-v2 contracts and schema, isolated dispatch path, reusable model state, fourteen examples, module Worker and studio workspace. Source lives in packages/contracts, packages/simulation-engine and apps/web. Evidence lives under docs/distributed.

Frozen installation and pnpm check include 142 tests, 48 original checks, 44 tandem comparisons and 66 historical matches. Vitest includes 1,200 prior and 2,000 new generated cases. Separate Chrome runs cover 20 legacy checks and 13 distributed comparisons. Six mutation tests detected defects. Commerce processed 1,406,363 events in a median 9.54 s under concurrent load. The retry fork reached its configured ceiling. Trace prefixes, live-key estimates, local draft persistence, continued downstream work and uncontrolled benchmark contention limit interpretation. Stop at Phase 3 for review.

## Phase 2 • Browser studio • 2026-12-15

Local checkpoint cdd4a62 preserves the audited repository. Added apps/web, the read-only occupancy adapter, scripts/studio.mjs, [architecture notes](docs/architecture/frontend.md), [guide](docs/ui/user-guide.md), [review and reproduction commands](docs/phase-2-report.md) and docs/ui/evidence. Phase 1 and audit measurements remain unchanged.

Frozen install and pnpm check cover production build, strict types, schemas, 114 tests (97 original), demo replay and 48 analytical checks. The first final formatting pass flagged scripts/studio.mjs, reformatted before repeating verification. The separate node scripts/studio.mjs Chrome run passed 20 grouped checks including 11 Node comparisons. Balanced had a small floating difference. A 1,440,051-event run reached its terminal message in 3.59 s with a 33.8 ms maximum heartbeat gap. These measurements apply only to this machine and browser. Browser storage, sampled observations and serial-v1 constrain the workflow. Other browsers remain unverified. Stop for engineering review.

## Phase 1.5 • Reliability audit • 2026-12-15

[Full audit and reproduction commands](docs/audits/phase-1-reliability.md). No commit existed. Before edits, archived all 60 original nonignored files in docs/audits/baseline.tar. The initial frozen gate passed 78 tests and 48 analytical comparisons. Engine 0.1.1 fixes three reproduced defects involving reset configuration, nonfinite diagnostic rates and serialization hooks. Added a bounded trace start offset. See packages/simulation-engine/src, tests, scripts, benchmarks, docs/audits and updated simulation references. No Phase 2 work.

- Corepack frozen install and pnpm check exited 0. Both builds, strict types, schema checks, 97 tests, demos, 48 analytical comparisons and formatting passed. V8 measured 98.01% lines and 96.09% branches. pnpm ignored esbuild's install script. The installed platform binary bundled the Worker successfully.
- Independent calendar matched 1200 chains. All 44 tandem comparisons passed in 40 runs. Original engine tests detected nine targeted mutants and differential testing caught the remaining denominator fault. All 66 historical result comparisons matched when normalizing just the version tag.
- Playwright verified classic Workers in Chrome and Edge. The initial module Blob attempt failed. Five small numerical differences from Node were reproduced by substituting browser log1p outputs. No exact cross-runtime guarantee.
- Benchmark, stress and sorting evidence is in docs/audits/data. The million-event median increased from 887.39 to 1057.44 ms. Peak sampled RSS is distinct from peak live memory. Exact sample sorting remains expensive when repeatedly requesting full results.

No known unresolved high or critical correctness defect. Remaining risks include synchronized tie sensitivity, limited trace representativeness, historical performance slowdown, untested non-Chromium browsers and deployed Worker loading. Stop for review before an editor milestone.

## Phase 1 • Local kernel review • 2026-12-15

Start with [the milestone report](docs/phase-1-report.md) for the full acceptance matrix and [comparison table](docs/simulation/comparison.md). Baseline inspection covered all prior contracts, generated schemas, tests, examples and decisions. The existing frozen install and check passed 41 tests. Added optional pending and sample ceilings, observation typing and explicit diagnostic stops in packages/contracts, regenerated the manifest schema and documented decisions in docs/adr/003-kernel.md.

The new packages/simulation-engine/src modules implement the clock and stable heap, lifecycle and controls, finite app and SQL stations, incremental sources, random streams, time integrals, latency ranks, traces and canonical replay. scripts, examples/overload.json, benchmarks, tests, root package configuration, lockfile and CI now exercise the headless package. README, IMPLEMENTATION_PLAN and docs cover methodology, semantics, evidence and limitations.

- Ran local tsc, schema generation, Vitest and Prettier throughout. The hand timeline distinguishes the last event from the later horizon. fast-check found a fractional-time utilization overshoot, corrected with complementary slot integrals. V8 coverage on engine source measured 98.43% lines and 95.57% branches. Seven suites passed 78 tests, no failures or skips.
- Ran node scripts/demo.mjs with the default and overload arguments. Both passed conservation and replay. SQL rejected 9701 measured visits in overload.
- Ran node scripts/analytical.mjs. The initial extra four-worker cell stopped at maxEvents. Retained its reproduction, documented the rate scaling before rerunning and preserved every tolerance. All 48 comparisons across 60 completed replications passed without drops.
- Ran node benchmarks/run.mjs for five workloads with five measured repetitions each. The largest processed 1199980 events in a median 887.39 ms. Maximum sampled process RSS for that workload was 149.86 MiB. See docs/benchmarks/results.json for machine and trial details.
- Final gate passed with exit 0 for corepack pnpm install --frozen-lockfile and corepack pnpm check. Both package builds, strict type checking, three schema comparisons, 78 tests, two compiled demos, 48 analytical checks and formatting passed.

Remaining constraints include serial chains only, bounded exact sample retention and cooperative cancellation. No remote CI, fresh-machine or browser verification. Stop for milestone review before Phase 2.

## Phase 0 • Verified locally • 2026-12-15

Initial inspection with Get-ChildItem -Force, git status and tool version checks found an empty directory without Git metadata. Windows 10.0.26300, Node 22.20.0, npm 10.9.3, Git 2.51.0.windows.2, Python 3.10.0 and Docker CLI 29.6.2 were present. No global TypeScript was needed. Sandbox restrictions initially blocked Git initialization and Corepack network access. Approved retries succeeded.

### Delivered

- Local main branch initialized with git init -b main. Root workspace configuration, lockfile, TypeScript settings, ignore rules and .github/workflows/check.yml establish the build.
- packages/contracts contains strict wire schemas, graph and workload admission checks, frozen manifest parser and event types. scripts/schemas.mjs generates the three committed-format JSON definitions in schemas/.
- examples/manifest.json and tests/contracts.test.ts cover import, round-trip, immutability, malformed graphs, quotas, field bounds and independent JSON Schema validation.
- AGENTS.md, IMPLEMENTATION_PLAN.md, README.md and docs/{architecture,adr,simulation} define contributor expectations, review gates, trust boundary, trade-offs, clock, randomness, termination and metrics.

### Verification

1. `pnpm install --fetch-retries=0` resolved the new workspace and generated pnpm-lock.yaml. Local tsc build and `node scripts/schemas.mjs` emitted declarations and three schemas.
2. Local Prettier formatting, tsc --noEmit and Vitest run passed with 41 tests. The README Node example loaded the compiled public export and returned the configured shop workload.
3. `corepack pnpm install --frozen-lockfile` confirmed the lockfile was current. `corepack pnpm check` exited 0 including strict type check, build, three schema drift checks, 41/41 tests in one suite and formatting.

### Boundaries and remaining work

No open local check failures. Remote GitHub Actions and fresh-machine installation remain unverified. No benchmarks or analytical results exist. Version 1 accepts only single-source serial app and SQL chains, fixed or exponential service and constant or Poisson input. JSON Schema alone cannot authorize execution. Runtime limits and observation handling are specified only.

Stop for review. Next is Phase 1, implementing the independent scheduler and seeded streams, request accounting, queue models, measured analytics and benchmark harness against the published criteria.

## Phase 6 (in progress) • Backend, auth and Yjs collaboration verified on Linux • 2026-12-20

Stages 1 to 5 and 7 are done and tested; stages 6 (web editor integration), 8 (shared archives UI), 9 (collaboration UI, performance measurements) and 10 (Docker Compose, final docs) are **not** done. Phase 7 has not been started.

### Delivered

- ADRs 004 to 007 in `docs/adr/` (backend and data, auth, collaboration, snapshots and migration). Deviation: the collab service is TypeScript because Yjs and `@archflow/contracts` are TypeScript. Only the API touches PostgreSQL.
- `backend/`: FastAPI, SQLAlchemy 2, Alembic migration 0001, Argon2id credentials, hashed opaque session tokens, rate limits, Owner/Editor/Viewer enforced per request, quotas, audit events, immutable `project_versions` and `experiment_archives` (database triggers), single-use collab tickets, internal API protected by a service secret.
- `packages/collab`: Yjs document model (field-granular nodes, edges, layout, settings), documented conflict rules, deterministic seeding, protocol and reconnecting client.
- `services/collab`: WebSocket service with first-frame ticket auth, per-update structural admission on a scratch clone, periodic authorization re-check, rate and connection limits, debounced persistence and compaction.

### Verification (reproduced on Linux, real PostgreSQL via pgserver, real sockets)

1. Backend: 41 pytest tests pass. Three deliberate mutations (removed workspace check, removed role check, ticket reuse) were each caught.
2. `tests/collab-doc.test.ts`: 20 tests including randomized convergence with duplicated and shuffled delivery.
3. `tests/integration` (`vitest.integration.config.ts`): 28 tests pass across two clients and a three-client convergence case, viewer write refusal, revocation, downgrade, logout, malformed and oversized frames, flooding, offline merge, reconnection, graceful restart, crash recovery, compaction, simulation isolation and archive supersession.
4. Full unit suite 208 tests, typecheck, Prettier and `schemas --check` exit 0.
5. Bug found by the tests and fixed: a viewer's empty sync reply was treated as a write. A second: re-seeding after a crash created a competing history, fixed by seeding from a fixed client id.

### Known limits

- The API validates versions structurally with the generated JSON Schemas. Semantic validation is `@archflow/contracts`, run in the client and in the engine before any run; the server will store a structurally valid but semantically invalid draft (tested, ADR 007).
- Not verifiable here: Docker, any browser, Windows. The `pnpm check` chain has not been run as one command because of the sandbox call cap. The integration tests need Python 3 with `backend/requirements-dev.txt` (`ARCHFLOW_PYTHON`) and are not part of `pnpm check`.

### Next

Stage 6 web integration, stage 8 and 9 UI, measurements with bounded workloads, Docker Compose and docs, then the final Phase 6 report.

## Phase 6 completion (stages 6, 8, 9, 10) - CONDITIONAL

Editor integration (`packages/collab` binding, `apps/web/src/collab`), shared projects/versions/archives UI, archive trust
labels and client-side replay verification, production config guards, ticket rate limit and purge, Docker/Compose files,
`pnpm verify` entry point, docs in `docs/collab/`. Verified: 226 unit, 53 backend, 38 integration tests, analytical, tandem,
replay-audit and mutation checks, typecheck, build, Prettier. NOT executed: Playwright suite (`scripts/collab-browser.mjs`) and
Docker Compose; both are reported BLOCKED by `pnpm verify`. See `docs/collab/phase-6-report.md`.

## Phase 6 verification closure, audit and preparation (2026-12-20) - still CONDITIONAL

Placement audit: an unrelated edit used to write the repaired (display-only) positions of other components into the shared
document, which could overwrite a collaborator's concurrent drag; fixed in `packages/collab/src/bind.ts` and covered by
`tests/collab-placement-audit.test.ts`. Browser suite hardened (no fixed sleeps, a race and a no-op wait removed, no-overlap
checks after merge and restart, a real change before saving a version). Docker persistence script and procedure added
(`scripts/compose-persistence.mjs`, `docs/collab/persistence-verification.md`): executed here against the real API, collab
service and web proxy, not against Docker. Direction D prototype reviewed (static checks only). Roadmap: `docs/ROADMAP.md`;
Phase 7 plan: `docs/phase-7-plan.md` (not started). Phase 6 closes only when the Windows browser suite and persistence
script pass.

## Phase 7.5 brought forward: production UI redesign (2026-12-20) - IN PROGRESS

Direction D approved. Token system, themes, shell, distributed studio and serial nodes are in `apps/web`; plan and surface status in `docs/ui-migration-plan.md`. 252 unit tests, typechecks and build pass. Not viewed in a real browser. Phase 6 remains CONDITIONAL; Phase 7 is pending.

## Phase 6 verification update (2026-12-20) - still CONDITIONAL

Persistence verify 19/19 on Windows after a full restart (user-reported; see `docs/collab/phase-6-report.md` section 20). Browser steps 11-13 root cause: the suite simulated a graph with unconnected test components (validator correctly disabled Step); suite fixed with a removal step plus a diagnostic precondition, regression-tested with the real validator. Readiness polling added to the persistence script. Browser suite and the one-command persistence run remain to be passed on Windows.

## Phase 6 CLOSED: PASS within documented scope (2026-12-20)

Windows (user-reported, artefacts in `docs/collab/browser/`): the full browser suite passed (all workflows 1-20, Chrome 159)
and `pnpm test:persistence` passed 29/29 with the original database volume preserved. Step 15 failed earlier because the
selector `[data-testid^="archive-"]` also matched the toolbar button `archive-result`; the disclosure was never missing, and
the locator is now scoped (commit `1ce6962`, regression test `tests/browser-contract.test.ts`). Sandbox gates at closure: 294
unit, 53 backend, 38 integration (one intermittent failure on a first run, not diagnosed), analytical, tandem, replay audit,
mutation harnesses (one intermittent failure, passes on rerun). Secret and publication audit: no credentials in the tree or in
34 commits; commit author email is personal (disclosed). Not production-ready: see limitations in
`docs/collab/phase-6-report.md` section 22.4. Roadmap for phases 7.5 to 13: `docs/roadmap-next-stages.md`.

## Stabilization and Phase 7.5 fixes (2026-12-20) - Windows acceptance pending

Rate-limit flake: not reproduced, cause of the original failure unproven; a real defect (non-idempotent `kick()`, 72 audit rows
per flood) was found and fixed with a regression test. Serial mutation harness flake: reproduced (about 20%), caused by
`--bail=1` racing the JSON reporter, fixed. Minimap, zoom and archive drawer fixes are implemented and unit-tested but not
seen in a browser; they need the Windows suite (new step 2b and drawer assertions). `backend/.env.example` is placeholder-only.
New `docs/engineering-guide.md`. Details: `docs/collab/phase-6-report.md` section 23.

## License, README and Phase 8 (2026-12-28)

MIT `LICENSE` added (commit `bf998d2`); `package.json` files declare `"license": "MIT"`. README rewritten with illustrations, screenshots
and tabbed setup (`8a4a767`); `CONTRIBUTING.md` and `SECURITY.md` added. Phase 8 has begun: pre-registration with addenda A to C, a reference
service (`validation/reference`), measurement drivers and a prediction script, all under `docs/validation/` and `validation/`.
E1 (one worker, run twice) is a negative result: the real service did not saturate at 130% of the capacity estimated from the isolated
component measurement, its median latency fell as load rose while the model's rose, and run-to-run noise on one machine exceeded the 15%
median tolerance. Report: `docs/validation/phase-8-e1-report.md`. No engine change was made. E2 to E7 and a second-machine run are not done.

## Phase 7.5 acceptance run (2026-12-28)

First Windows browser run failed at step 15: after "Replay and verify" the verdict text widened the archive table past the drawer
(889 px in 759 px). Fixed with a fixed-layout ledger (`b80226a`) and a static test. After a rebuild, `pnpm test:browser` passes every step
and `pnpm test:persistence` passes 29/29. Not yet done: visual-regression baselines, 125% scale, owner sign-off. Known cosmetic issues:
presence cursor label overlaps node text; "Current revision" badge wraps in the narrow revision column.

Visual baselines (2026-12-28): `pnpm test:visual` (`scripts/visual-baseline.mjs`) captures the distributed studio idle and after a run at
1440x900, 1024x768, 800x600 and 1280x720 at 125% scale, in both themes, and compares with `docs/visual-baselines/`. Implemented and
contract-tested (306 unit tests), **not yet executed**: baselines still have to be generated with `--update` on Windows and reviewed.
Gates at this point, in the sandbox: 306 unit, 55 backend, 39 integration, typecheck and prettier clean.

Visual baselines generated and reviewed (2026-12-29): 16 captures, second comparison 0.000% differ. Review found four layout defects, all fixed
with static tests (`cc3607a`, `3437f5c`, `8b2fb91`). Known cosmetic issue: at 800px the "Result" top-bar label is clipped. Not covered: other
browsers, other operating systems (baselines are only comparable on this kind of machine).
