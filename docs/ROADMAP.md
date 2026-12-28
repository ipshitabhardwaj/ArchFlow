# ArchFlow roadmap

| Phase | Name                                                                     | Status                                                                                                                                                                                                                                                                                |
| ----- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0-5   | Kernel, studio, distributed execution, experiments, simulated resilience | done and reviewed                                                                                                                                                                                                                                                                     |
| 6     | Collaboration verification and closure                                   | **PASS within its documented scope and limitations** (2026-12-20): full browser suite and automated persistence passed on Windows (user-reported)                                                                                                                                     |
| 7.5   | UI visual acceptance and remaining polish                                | **IN PROGRESS**: fixes for minimap/zoom proportions and archive drawer clipping are implemented and statically tested; **Windows browser acceptance pending** (`docs/collab/phase-6-report.md` section 23.3). Still open: access-ended page styling, presence label overlap, Lab tabs |
| 8     | Empirical validation against reference infrastructure                    | **IN PROGRESS**: pre-registration, reference system and E1 done; E1 **not reproduced** beyond the light-load regime (`docs/validation/phase-8-e1-report.md`). E2 to E7, a second machine and the final report remain                                                                  |
| 9     | OpenTelemetry ingestion and model calibration                            | planned, not started                                                                                                                                                                                                                                                                  |
| 10    | Architecture regression testing and CI integration                       | planned, not started                                                                                                                                                                                                                                                                  |
| 11    | Automated architecture optimization and failure discovery                | planned, not started                                                                                                                                                                                                                                                                  |
| 12    | Evidence-grounded autonomous architecture investigator                   | planned, not started (replaces and defers the old Phase 7 reviewer; design in `docs/phase-7-plan.md`)                                                                                                                                                                                 |
| 13    | Production hardening, external validation, deployment                    | planned, not started                                                                                                                                                                                                                                                                  |

Objectives, scope, dependencies, acceptance criteria, verification methodology and non-goals for each planned phase:
**`docs/roadmap-next-stages.md`**. That plan puts empirical grounding (8, 9) before automation built on the model (10-12):
the first comparison with a real system (Phase 8, E1, single machine) found that the simulator does not yet reproduce the saturation point or the median latency under load; see `docs/validation/phase-8-e1-report.md`.

## Phase 6 closure (recorded 2026-12-20)

Criteria from the earlier roadmap and their evidence. Windows rows are user-reported runs on the user's machine; the
committed `docs/collab/browser/log.json` and screenshots are the artefacts of that run. Sandbox rows were executed by the
assistant in a Linux scratch copy. Details and limits: `docs/collab/phase-6-report.md` section 22.

| #   | Criterion                                                                                                        | Result                                                                                              | Where it ran    |
| --- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------- |
| 1   | `pnpm test:browser` exits 0: all 20 workflows (15 recorded step groups) pass                                     | met                                                                                                 | Windows, Chrome |
| 2   | `pnpm test:persistence` exits 0 on the rebuilt Compose stack (29/29, same database volume)                       | met                                                                                                 | Windows, Docker |
| 3   | Compose images rebuilt from a commit with the layout and placement fixes                                         | met (user-run `docker compose up --build`; the exact image build commit is not recorded in the log) | Windows         |
| 4   | Linux-side gates green: unit, backend, integration, typecheck, build, Prettier, analytical, tandem, replay audit | met (see report section 22 for the last run per gate)                                               | sandbox         |
| 5   | Report updated with the outputs of 1 and 2 and the verdict changed by a commit that says so                      | met (this commit)                                                                                   | n/a             |

Phase 6 is **not** claimed to be production-ready. Limitations that remain are listed in the report, section 22.

Update 2026-12-20: Phase 7 (AI reviewer) is deferred to Phase 12; the user approved Direction D and brought 7.5 forward
earlier.
