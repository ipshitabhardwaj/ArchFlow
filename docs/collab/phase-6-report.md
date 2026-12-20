# Phase 6 engineering report

## 0. Windows execution evidence (reported by the user, run on their laptop; not reproduced in this sandbox)

Environment: Windows, Node 22.20.0, Python 3.10.0, pnpm 10.28.2, Docker 29.6.2, Compose 5.3.1.

| Item                                                               | Status                                                                                                                                                                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose config` validation                                 | passed (user-reported)                                                                                                                                                                                                    |
| `docker compose up --build --wait`                                 | succeeded; db, api, collab healthy; migrate exited 0; web at 127.0.0.1:8080 (user-reported)                                                                                                                               |
| Frozen pnpm install, production build                              | succeeded (user-reported)                                                                                                                                                                                                 |
| Browser suite steps 1-5                                            | passed (user-reported)                                                                                                                                                                                                    |
| Browser suite step 6                                               | FAILED: `example graph has an application pool`                                                                                                                                                                           |
| Browser steps 6-20                                                 | **pending re-run**. A second user-reported run failed again at step 6 at `collab-browser.mjs:224`, the line number of the pre-fix script (the fixed script moves that assertion), so that run used a copy without the fix |
| `docker compose restart collab` and `restart api`                  | both restarted and returned to health-check starting (user-reported)                                                                                                                                                      |
| `docker compose stop` then `up --wait` (no `-v`)                   | all five containers stopped; db, api, collab, web Healthy, migrate Exited (user-reported; exit code not shown)                                                                                                            |
| Data persistence across stop/up                                    | **still pending**: no check yet that a project, version or archive created before the restart survives; healthy containers alone do not prove it                                                                          |
| Compose restart, persistence, end-to-end through the container web | **pending**                                                                                                                                                                                                               |

Step 6 root cause: wrong fixture assumption in the test. The example graph (`scenario(1)`) names its application nodes
`east` and `west`; the suite looked for ids starting with `app`. Not an application defect. Fixed by selecting components
by rendered kind (class `infra app` / `infra cache`), keeping every assertion. The same prefix assumption in the
simulation-isolation step was fixed the same way. Remaining selectors and labels were cross-checked against the source
(button names, field aria-labels `slots`/`capacity`, test ids, note texts); they have still not been executed.
The sandbox cannot run Chrome, so the corrected suite has **not** been run since the fix.
The pip conflict (`sse-starlette`/`starlette`) belongs to the global Python; see windows.md for the isolated venv.

### Third Windows browser run (user-reported log in `docs/collab/browser/log.json`)

Steps 1-5 passed again and step 6 got past the fixture assertion, then failed: `getByTestId('infra-cache1')` click timed out
(element visible, enabled and stable, then not clickable). **Genuine application defect found**: the collaboration shell's page
styles (`.shell main`, `.shell header`, `.shell input/select/table/td/th/small`) also matched the studio rendered inside the shell,
squeezing it into a padded 1040 px column taller than the viewport (clipped header, tiny canvas, page scroll, click target moved
out of reach). Fix: those rules now exclude anything inside `main.graph`. Regression coverage: `tests/collab-layout.test.ts`
(fast suite, includes a check that the guard detects the old rule) and a new layout assertion in browser step 2 (studio spans the
viewport, page does not scroll). The fix has been verified only by typecheck, build and the unit test; **the browser run with the
fix has not happened**, so steps 6-20 remain pending.

### Fourth Windows browser run: `bucket1` intercepts clicks on `cache1`

Run at 10:18 UTC, after the layout fix (commit 39f965d 10:07, `apps/web/dist` rebuilt 10:16), so that run contained the layout fix.
Evidence and conclusion, in the order asked:

1. Rendered boxes: the 05-converged screenshot shows **five** component boxes for six components (web, router, east, west and
   one more). `cache1` and `bucket1` occupy the same box; the one on top is selected.
2. Overlap: yes. Both clients compute the new component's position from their own copy of the same document.
3. Placement logic: `add()` placed every new component at `x = max(layout x) + 276, y = 0` with no collision check, so two
   concurrent adds on the same state get identical coordinates. Reproduced as a passing "evidence" test in
   `tests/collab-placement.test.ts`.
4. React Flow / fitView: not a cause. `fitView` and the viewport transform scale both nodes identically; with identical
   positions they coincide at any zoom. The earlier layout bug (page CSS leaking into the studio) was separate and is fixed.
5. Stacking and selection: the selected or later-rendered node is painted on top; that is normal React Flow behaviour and is
   what made `bucket1` intercept pointer events. Not a defect.
6. CRDT: the layout entries merge correctly and converge; the CRDT faithfully preserved two identical positions. It did not
   introduce them.
7. The test was clicking a legitimately obscured node. It was right to fail; no force-click, sleep or timeout change is used.
8. Docker: the Compose images were built before both fixes, so **the running Compose web image contains neither fix** and must be
   rebuilt (commands below). The browser suite does not use Compose: it serves `apps/web/dist` from `pnpm build`.
   Fix: `placeNew` (collision-aware, first free row of the next column) replaces the inline rule, and `separateCoincident` gives
   components stored at identical coordinates distinct display slots, ordered by id, as a pure function of the converged layout.
   Explicit positions (dragging) are never moved, the function is idempotent, and every replica shows the same result.
   Tests: `tests/collab-placement.test.ts` (7; the concurrent-add and no-loop tests fail if the repair is removed), plus a new
   browser assertion in step 5 that no two components overlap on screen on any client. Verified here: 235 unit tests, typecheck,
   build, Prettier, 10 integration tests. **Browser steps 6-20 remain unexecuted.**

## 1. Verdict: CONDITIONAL

Everything verifiable in this sandbox passes. Two acceptance items are **not executed**: the Playwright multi-context
browser suite (no Chrome obtainable: browser download failed) and Docker Compose (no Docker). No screenshots exist and
none are claimed. Not an unconditional pass.

## 2. Stages

6 editor integration, 8 shared projects and archives, 9 collaboration UI, 10 infrastructure: implemented. Stages 3-5 and
7 landed in commit 1560282. Phase 7 not started.

## 3. Git

c47514d (Phase 5), 1560282 (Phase 6 partial), then the Phase 6 completion checkpoint. Nothing pushed.

## 12. Test counts and exit codes (Linux sandbox, run via `scripts/verify.mjs` or directly)

| Check                                           | Result                                                       |
| ----------------------------------------------- | ------------------------------------------------------------ |
| Typecheck, Vite build, Prettier, schemas        | exit 0                                                       |
| Unit (vitest)                                   | 226 passed (208 baseline + new collab bind/doc/config tests) |
| Backend pytest (real PostgreSQL)                | 53 passed (41 baseline + 12)                                 |
| Integration (real sockets)                      | 38 passed (28 baseline + 7 editor + 3 proxy)                 |
| Analytical, tandem, replay-audit                | exit 0                                                       |
| Mutation harnesses (serial, chaos, distributed) | exit 0                                                       |
| Browser suite                                   | BLOCKED (exit 3)                                             |
| compose-config / compose-up                     | BLOCKED (exit 3)                                             |

Earlier collaboration defects remain regression tests: viewer empty sync not a write (`collab.integration.ts`), deterministic
re-seeding after a crash (`collab-doc.test.ts`, crash recovery test).

## 9. Security

See security.md. Findings fixed: forged archive result, order-array growth, ticket limits/purge, unsafe production config,
internal API exposure through the proxy, offline edits after downgrade. No unresolved critical/high defect known.

## 11. Performance

See performance.md (single host, loopback).

## 14-16. Docker, limitations, blockers

Compose files are written, YAML-parsed only. Limitations: distributed documents only; nested fields are last-write-wins;
client-submitted archives only; process-local rate limits; no UI-thread measurement. Blockers: browser suite and Docker.
Windows commands: operations.md. The browser suite selectors have never run against the real DOM and may need fixes.

## 18. Acceptance matrix

| Criterion                                                | Status                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------ |
| Baseline preserved, no tests weakened                    | Met                                                                |
| Editor integration, undo isolation, simulation isolation | Met (binding, integration and unit tests); UI not browser-verified |
| Shared projects, archives, trust labels                  | Met (API and integration); UI not browser-verified                 |
| Collaboration UI                                         | Implemented, builds; visual behaviour **pending browser run**      |
| Security review and regressions                          | Met                                                                |
| 20-step browser journey                                  | **Pending (blocked)**                                              |
| Performance measurements                                 | Met with stated limits                                             |
| Docker Compose                                           | **Pending (blocked)**                                              |
| Unified verification entry point                         | Met                                                                |
| Documentation                                            | Met                                                                |

## 19. Placement audit and closure preparation (2026-12-20)

Defect found and fixed: `applyToYjs` compared the document against the _displayed_ layout, so any edit also wrote the
display-only repair of coincident components (`separateCoincident`) into the shared document. A concurrent drag by another
client could then lose to that write. Now a position equal to what the replica already shows is not a write. Evidence:
`tests/collab-placement-audit.test.ts` (fails 4 of 9 when the fix is removed). Also verified with real Yjs replicas: many
simultaneous adds converge to identical distinct positions; the displayed layout is independent of update arrival order
(all six orders of three updates); applying the projection back is a no-op (no update loop); deliberately overlapping but
non-identical positions are never moved; undo and redo of the local add are exact and leave a collaborator's component
alone; an offline replica and a duplicate delivery add no conflict; slot geometry covers the rendered width in
`distributed.css`; layout changes alter neither the model, its canonical JSON nor the replay fingerprint. Known limit by
design: two components stored at exactly the same coordinates cannot be told apart from a concurrent-add collision, so one is
shown apart.
Browser suite review (not executed): see `docs/ROADMAP.md` for closure criteria. Docker persistence: see
`docs/collab/persistence-verification.md`. The verdict stays CONDITIONAL.

## 20. Docker persistence verification (Windows, user-run) and browser-suite step 11-13 root cause (2026-12-20)

**Persistence: substantive verification passed (reported by the user from the Windows Docker stack, not executed in the
authoring sandbox).** All 10 pre-restart checks passed (`seed`), the complete stack was stopped and restarted, and
`node scripts/compose-persistence.mjs verify` then passed 19/19 checks. Preserved across the restart: existing sessions,
authentication, project membership and permissions, immutable versions, canonical document content, experiment archives,
deterministic replay, collaborative documents, and the original PostgreSQL volume.

**Test-orchestration defect (not a persistence defect).** The first automated post-restart attempt failed on readiness:
`docker compose up --wait` returns when container healthchecks pass, but the proxy can still refuse or answer 502 for a
moment. There is no evidence of a persistence-logic defect and none was changed. `scripts/compose-persistence.mjs` now polls
the public endpoints (`/` and `/api/readyz`) with bounded exponential backoff (default 120 s, `--ready-timeout`), logs each
state change, and on timeout reports every endpoint's last state plus the `docker compose ps/logs` commands. The polling
(`scripts/readiness.mjs`) is unit-tested with a fake clock (`tests/readiness.test.ts`). The automated one-command
workflow (`test:persistence`, mode `all`) was then re-run on Windows and passed 29/29 (see section 21).

**Browser suite, steps 11-13: Step stayed disabled. Root cause: a test defect, not an application defect.** Steps 5-9 add
a cache, a rate limiter, a job queue and a fan-out only to exercise concurrent creation, offline merge and placement.
None is connected. The graph validator (`parseGraph`) rejects them (`Unreachable cache1`; connected partly:
`bucket1 needs 1-1 next links`, `cache1 needs 1-1 origin links`), the studio shows that reason in an alert and disables Run
and Step, which is the intended behaviour. The suite then tried to simulate that invalid graph. Verified with the real
validator (`tests/graph-runnable.test.ts`: unconnected fails, partially connected fails with the missing-link message,
fully connected passes, removal restores the original graph byte for byte). Fix in `scripts/collab-browser.mjs`: a new step
"10b" has the owner remove, through the UI, exactly the components the suite added, asserts that all three clients converge on
the original architecture and that no validation alert remains, and step 11 now asserts Step is enabled with the alert text as
the failure message instead of waiting on a disabled button. No assertion was weakened or removed; one precondition and one
convergence check were added. This step has **not** been executed in a real browser (none is available to the author).

**Phase 6 remains CONDITIONAL** until the complete browser suite and the automated persistence workflow pass on Windows.

## 21. Windows evidence: automated persistence and simulation isolation (2026-12-20, user-reported)

**Automated Docker persistence: PASS, 29/29** (`pnpm test:persistence`: 10 pre-restart and 19 post-restart checks). The new
readiness polling was exercised for real: attempt 1 ECONNRESET on both public endpoints, attempt 2 HTTP 200 on both, ready
after 530 ms. Preserved: the original PostgreSQL volume, authentication sessions, permissions, immutable versions,
experiment archives, collaborative documents and deterministic replay. No further persistence changes are indicated.

**Browser suite: steps 10b, 11-13 and 14 pass in the Windows browser.** Verified there: restoration of a runnable graph,
simulation snapshot isolation during a concurrent architecture edit, and experiment archiving.

**Browser suite, step 15: failure and root cause.** `assert.match(row.innerText(), /client-submitted/)` received the text
"Archive result". The locator `[data-testid^="archive-"]` is a bare prefix selector, and the toolbar button "Archive result"
has `data-testid="archive-result"`, which also starts with `archive-`; it precedes the drawer in document order, so
`.first()` returned the button, not a row. The provenance disclosure was not missing: every archive row renders
"client-submitted · manifest bound to vN" with the replay verdict beside it (`Shell.tsx`). It is a latent selector defect
(the test id family collides with a fixed id), not caused by the redesign and not a weakened disclosure. Fix: the suite now
scopes to the dialog "Experiment archives" and to `tr[data-testid^="archive-"]`; the assertion and the replay check are
unchanged. Regression coverage: `tests/browser-contract.test.ts` (static contract between the scripts and the production
components): every test id a script uses exists; a prefix selector may not match a fixed id unless tag-scoped or excluded
(mutation-checked: restoring the old locator fails it with "also matches archive-result"); the archive-row selector targets
the drawer and the disclosure and verdict elements exist; every literal button, label and combobox name a script uses is
present in the UI. The audit of the remaining steps (15-20) found no further stale selector.

Phase 6 remains CONDITIONAL until the complete browser suite passes on Windows.
