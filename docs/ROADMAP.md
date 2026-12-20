# ArchFlow roadmap

| Phase | Name                                                                             | Status                                                                                                                                                                                                                                                                                                                                                                          |
| ----- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0-5   | Kernel, studio, distributed execution, experiments, simulated resilience         | done and reviewed                                                                                                                                                                                                                                                                                                                                                               |
| 6     | Collaboration verification and closure                                           | **CONDITIONAL**: implemented and committed; closure needs the real multiplayer browser suite and the automated Docker persistence workflow to pass on the Windows machine (criteria below). Persistence: automated `test:persistence` passed 29/29 on Windows (user-reported). Browser suite: steps through 14 pass on Windows; step 15 selector defect fixed, full run pending |
| 7     | Evidence-grounded AI architecture reviewer                                       | planned, not started: see `docs/phase-7-plan.md`                                                                                                                                                                                                                                                                                                                                |
| 7.5   | Complete product design and UX overhaul (Direction D, brought forward)           | **IN PROGRESS**: direction approved; foundation, shell, distributed studio and serial nodes are in production; remaining surfaces tracked in `docs/ui-migration-plan.md`. Not verified in a real browser yet                                                                                                                                                                    |
| 8     | Production hardening, performance, security, documentation and release readiness | planned                                                                                                                                                                                                                                                                                                                                                                         |

Update: the user approved Direction D and brought 7.5 ahead of 7. The Phase 7 AI reviewer is still pending and unstarted, and Phase 6 stays CONDITIONAL, independent of the redesign.

Original rationale (superseded for ordering): The AI reviewer (7) reasons over real architecture manifests and engine results, so it should land on
the stable collaborative data model from Phase 6. The design overhaul (7.5) comes after the reviewer so the reviewer's
surfaces (findings, evidence links, proposed experiments) are designed once with the rest of the product rather than
retrofitted. Phase 8 then hardens the whole product.

## Phase 6 closure criteria (all must hold; none is claimed yet)

1. `corepack.cmd pnpm test:browser` exits 0 on Windows: every workflow in `scripts/collab-browser.mjs` passes, including
   concurrent creation without overlap, collaborative field edits, viewer inertness, offline edit and reconnect, isolated
   simulation runs, archive creation and replay, service restart and permission revocation.
2. `corepack.cmd pnpm test:persistence` exits 0 against the rebuilt Compose stack: sessions, roles, project, immutable
   version, archive (replayed to the same fingerprint) and the collaborative document survive `docker compose stop` and
   `up --wait`, and the database volume is the same one.
3. The Compose images were rebuilt from a commit that contains the layout and placement fixes.
4. The Linux-side gates stay green: unit, backend, integration, typecheck, build, Prettier, analytical, tandem, replay audit,
   mutation checks.
5. `docs/collab/phase-6-report.md` is updated with the pasted outputs of 1 and 2 and its verdict changed from CONDITIONAL
   by a commit that says so.
