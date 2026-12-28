# Phase 6 engineering report

**Verdict (2026-12-20): PASS within the documented scope and limitations (section 22).** The earlier CONDITIONAL verdict
(section 1) is kept as history. This is not a claim of production readiness.

## 0. Windows execution evidence (reported by the user, run on their laptop; not reproduced in this sandbox)

> **Historical.** This table records the first Windows runs, before the fixes described in sections 20 to 23. Its "pending" and
> "failed" rows are superseded by section 22 (formal closure) and section 23.5 (the passing Windows runs of 2026-12-28).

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

## 1. Verdict: CONDITIONAL (historical; superseded by section 22, PASS within scope)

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

| Criterion                                                | Status                                                                                              |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Baseline preserved, no tests weakened                    | Met                                                                                                 |
| Editor integration, undo isolation, simulation isolation | Met (binding, integration, unit tests and Windows browser run)                                      |
| Shared projects, archives, trust labels                  | Met (API, integration and Windows browser run)                                                      |
| Collaboration UI                                         | Functional behaviour met in the Windows browser run (section 22); visual defects remain (Phase 7.5) |
| Security review and regressions                          | Met                                                                                                 |
| 20-step browser journey                                  | **Met on Windows (section 22)**                                                                     |
| Performance measurements                                 | Met with stated limits                                                                              |
| Docker Compose                                           | **Met on Windows (section 22): up --build --wait, persistence 29/29**                               |
| Unified verification entry point                         | Met                                                                                                 |
| Documentation                                            | Met                                                                                                 |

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

## 22. Formal closure: Phase 6 PASS within scope (2026-12-20)

### 22.1 Evidence, by where it was executed

**Executed on the user's Windows machine (user-reported; artefacts committed).** Chrome 159.0.8154.110, Node 22.20.0,
Docker Compose stack built with `docker compose up --build --wait`.

| Evidence                                                            | Result                                                                                                                   | Artefact                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| `pnpm test:browser` (Playwright, three authenticated users)         | exit 0, "all steps passed", 15 recorded step groups covering workflows 1-20, 2026-12-20 15:05:41-15:06:14 UTC            | `docs/collab/browser/log.json`, 8 PNGs |
| `pnpm test:persistence` (seed, `compose stop`, `up --wait`, verify) | 29/29 (10 pre-restart, 19 post-restart); readiness polling: attempt 1 ECONNRESET, attempt 2 HTTP 200, ready after 530 ms | user's console output (not committed)  |

What the browser run covers: concurrent component creation without overlap; different-field concurrent edits; viewer
inertness; offline edit and reconnect merge; restoration of a runnable graph; simulation snapshot isolation while another
editor changes the architecture; experiment archiving after a saved version; archive inspection with the
`client-submitted` provenance disclosure; deterministic archive replay to the stored fingerprint; the earlier-revision
indicator; collaboration-service restart with reconnect and document recovery; permission revocation during an active
connection. What persistence covers: the original PostgreSQL volume (same creation time), sessions, roles, project,
immutable version, archive (replayed to the same fingerprint) and the collaborative document survive a full stop and start.

The Vite WebSocket `ECONNRESET`/`ECONNREFUSED` lines in the console come from the deliberate collaboration-service restart;
the reconnect and recovery assertions that follow passed.

**Executed in the assistant's Linux scratch copy (not Windows, no Docker, no browser).** Run at closure, from the tree that
contains commits `1ce6962` and `dff6823`:

| Gate                                                        | Result                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------- |
| Typecheck (root and web), Vite build                        | pass                                                        |
| Unit (vitest)                                               | 294 passed, 37 files                                        |
| Backend (pytest, real PostgreSQL)                           | 53 passed                                                   |
| Integration (real sockets)                                  | 38 passed on the rerun; **one run failed** (see 22.3)       |
| Schemas, demo, analytical, tandem, replay-audit (`--check`) | all exit 0 (replay audit: 66 normalized matches)            |
| Mutation harnesses (serial, chaos, distributed)             | pass on rerun; **one serial-harness run failed** (see 22.3) |
| Prettier (`prettier --check .`)                             | pass, run after the final documentation edits               |

**Not executed anywhere for this closure:** `pnpm verify` end to end (its browser and Docker stages cannot run in the
sandbox), any browser other than Chrome, any OS other than Windows (browser suite) and Linux (sandbox), HEAD-specific Windows
re-run after the docs-only commit (the run above was on the tree containing `1ce6962`; `dff6823` changes only docs and
artefacts). `log.json` records no git commit and no image identifiers, so the exact build under test is established by the
user's report, not by the log.

### 22.2 Publication audit (the repository is public)

- **Working tree and all 34 commits** scanned for private keys, cloud, GitHub, Slack, Google and generic `sk-` token patterns
  and for credential-shaped assignments. No match for a real credential. Matched lines were test fixtures
  (`backend/tests/conftest.py`, `tests/integration/*`, `backend/tests/test_config.py`), generated-at-run values
  (`scripts/compose-persistence.mjs` builds its password with `randomBytes`) and placeholders. Values are not reproduced here.
- `.env` and `.env.*` are git-ignored (only `.env.example` files are tracked) and no `.env`, key, certificate or
  `.persistence-state.json` file appears anywhere in history. The persistence state file, which holds throwaway users'
  random password, is ignored and untracked.
- The root `.env.example` has empty secret fields; `backend/.env.example` has non-empty development values. They look like
  placeholders (low variety and wording); they are not used as the Compose secrets (Compose requires the user's own `.env`).
  **Recommendation:** replace them with obvious markers (`change-me`) so no reader mistakes them for a working secret.
- A test fixture in `backend/tests/test_config.py` is a random-looking 32-character string used only to prove production
  config validation accepts a strong secret. It protects nothing. Acceptable, but it will trip generic scanners; add an
  allowlist entry when scanning is automated (Phase 10).
- `docs/collab/browser/log.json`: node and Chrome versions, timestamps, step names and timings. No emails, cookies, tokens,
  addresses or IDs.
- The eight screenshots were viewed. They contain test display names (for example Vera, Olivia, Eli), no email addresses,
  no cookies or tokens, no local paths and no real data. PNG files carry no text or EXIF chunks. The test users are
  `<name>-<timestamp>@example.com`, which do not appear in any artefact.
- No tracked file contains a local Windows path or a username.
- **Disclosure, not a defect:** all 34 commits use the author's personal Gmail address. It becomes public on push. GitHub's
  `noreply` address plus the "keep my email private" setting avoids this for future commits; rewriting history is outside
  this task and was not done.
- Not done: an entropy-based scan with a dedicated tool (gitleaks, trufflehog; neither is installed in the sandbox) and a
  scan of binary files other than the PNG chunk check. Pattern scanning can miss unusual secrets.

### 22.3 Test instability observed during closure

Two checks failed once and passed on rerun in the sandbox. They were not changed or weakened and the cause is not
diagnosed:

- `tests/integration/collab.integration.ts` > "flooding updates triggers the rate limit" (waits up to 3 s for an action): 1
  failure in the first full integration run; 3 of 3 isolated runs and 2 of 2 further full runs passed. It is time-bounded
  and probably load-sensitive.
- `scripts/mutations.mjs` failed its internal assertion at the sixth mutant on one run (a mutation that stops decrementing
  an active counter; a hang until the 90 s child timeout would produce that assertion) and passed on rerun.

Both were investigated afterwards; see section 23. Neither involves the Windows evidence above.

## 23. Stabilization and Phase 7.5 fixes (2026-12-20)

### 23.1 Rate-limit integration test

Not reproduced: 6 of 6 isolated runs under CPU load, 3 of 3 full runs under 3-CPU load, 2 of 2 further full runs. The failing
message of the original failure was not captured, so its cause is **not proven**. Investigating it found a real defect:
`CollabServer.kick()` was not idempotent. `ws.close()` takes a round trip, frames already in flight were still handled, each
failed the token bucket and kicked again, and each kick wrote an audit row. One 80-frame flood produced 72
`collab.rate_limited` audit rows (`rejected` 72, `applied` 10). Fix: a `kicked` flag on `Conn`; `kick()` returns early and
`onMessage()` ignores frames of a kicked connection. New test "a flood is rejected and audited once, not once per frame already
in flight" fails without the fix ("expected 72 to be 1") and passes with it. The original test and its assertions are
unchanged. Whether this defect caused the one observed failure is plausible but unproven.

### 23.2 Serial mutation harness

Reproduced: about 2 runs in 10 for mutant 6 (`s.active--` to `s.active+=0`). vitest exited 1 (mutant killed) but the JSON
report held no failing test, so the harness assertion failed on a detected mutant. Cause: `--bail=1` over parallel test files
races the JSON reporter. Fix: remove `--bail=1` (comment in `scripts/mutations.mjs`); detection assertions are unchanged.
Without it, 15 of 15 runs were identical (14 failing tests for that mutant). `docs/audits/data/mutations.json` was
regenerated; failure lists are now complete rather than truncated at the first failure.

### 23.3 Phase 7.5 layout fixes

Root cause (found by reading the CSS against the Windows screenshots): xyflow gives Controls and MiniMap the classes
`react-flow__panel bottom left`; the application's own `.left`, `.right` and `.top` layout classes also matched them, which
made the zoom control sidebar-wide and gave the minimap padding and a scroll container. The archive drawer was widened by the
table's minimum content width and by `.graph td{max-width:700px}`. Changes: a guard block in `redesign.css`, fixed minimap
size (168x104), a `wide` Dialog variant for archives (`Shell.tsx`), a single-track drawer grid with wrapping table cells.

Verified in the sandbox (static checks and unit tests only): `tests/design-tokens.test.ts` asserts the guard rules and the
drawer rules exist, theme tokens match across light and dark, no hard-coded colours, WCAG contrast.
**Required Windows browser acceptance** (at the time of writing not executed, no browser in the sandbox; done, see 23.5): the actual zoom and minimap proportions,
drawer clipping, the viewport sweep at 1440x900, 1280x720, 1024x768 and 800x600 (new suite step `2b`, plus drawer fit
assertions in step 15), and a visual light and dark check. Not addressed: the unstyled access-ended page, cursor and presence
label overlap, and the Lab tabs restructure.

### 23.3a Live inspection (2026-12-28, built-in browser pane on the owner's machine, Docker build of the commits named)

Looked at in a real browser by the assistant (single viewport about 1211x908, dark and light, distributed studio, Lab, serial
studio, sign-in screen; not Chrome 159 at 1440x900 and not the automated suite):
the zoom control is compact; the component library no longer overflows (counts read "3 components"); the minimap is 168x104
with no scrollbars (measured `scrollWidth <= clientWidth`) after two corrective fixes (explicit svg size, then svg 100% of
the bordered box); the inspector link list and the themed file input render correctly; the light theme is consistent.
Found and fixed after that inspection but **not yet re-inspected**: minimap node visibility in the light theme, wrapping unit
suffixes in the serial inspector. Not inspected: the archive drawer, presence cursors, the access-ended screen, widths other
than the one above, 125 % scale. Those remain for the Windows suite and owner sign-off.

### 23.4 Secrets placeholder

`backend/.env.example` now holds only `change-me` values. Production validation also refuses the `change-me` database
password; `backend/tests/test_config.py` asserts that the shipped example can never pass production validation.

### 22.4 Scope of the PASS and limitations that remain

Phase 6 passes for: distributed-architecture documents edited collaboratively by authenticated users in one project, on a
single host (Docker Compose, loopback), with the Chrome-driven suite above.

Known limitations (none removed by this closure):

- Archives are **client-submitted**. The server stores and hashes them but never recomputes a result; the UI says so, and
  confidence comes only from a replay run in the viewer's own browser.
- Distributed documents only (not the serial studio); nested configuration fields are last-write-wins.
- Rate limits, presence and document ownership are process-local: one collaboration service instance only.
- Only Chrome on Windows (browser) and one Linux sandbox (unit, integration, backend) have executed the tests; no Firefox,
  Safari, macOS or CI evidence. One machine, one run of each Windows workflow; run-to-run repeatability on Windows is
  unmeasured.
- Performance figures are single-host loopback (`performance.md`); no UI-thread measurement; no load test on real hardware.
- No TLS termination, backup/restore drill, external security review, accessibility audit by a third party, or
  horizontal-scaling test. Security review was by the authors only.
- The simulator has not been validated against a real system (Phase 8).
- The redesigned UI functionally works in the Windows run, but the screenshots show visual defects (minimap and zoom control
  proportions, clipped archive drawer, unstyled access-ended page). These belong to Phase 7.5 and do not affect the Phase 6
  collaboration criteria.

### 22.5 Commits

`1ce6962` (browser suite locator fix and contract test), `dff6823` (Windows evidence in docs), then the commit titled "Phase 6 closure" (the
latest commit that touches this section). Nothing is pushed.

Next stages: `docs/roadmap-next-stages.md`.

### 23.5 Windows acceptance of Phase 7.5 (2026-12-28, user-run on Windows, Chrome; reported logs)

- `corepack.cmd pnpm test:persistence`: 29/29 checks passed; the database volume was the same one before and after.
- `corepack.cmd pnpm test:browser`: first run **failed at step 15** (`archive drawer scrolls horizontally after replay`, scrollWidth 889 against
  clientWidth 759). Cause: the replay verdict text widened the archive table past the drawer. Fixed with a fixed-layout ledger (`b80226a`) and a static
  test. After rebuilding the stack, every step passed, including viewport step 2b and drawer step 15 (two complete passing runs, 23:16 and 23:29 local).
  The `ws proxy error` lines in that output come from step 18, which restarts the collaboration service on purpose.
- Cosmetic defects found in those screenshots and fixed with static tests: the revision badge split across two lines, and the presence label sat on the
  pointer (`b1e3dba`; the label now sits clear of it, but it can still cover node text when a peer's pointer is over a node).
- `corepack.cmd pnpm test:visual` (new, `scripts/visual-baseline.mjs`): baselines for the distributed studio, idle and after a run, at 1440x900,
  1024x768, 800x600 and 1280x720 at 125% display scale, in both themes (16 images in `docs/visual-baselines/`). Reviewing them found four more
  defects, all fixed with static tests (`cc3607a`, `3437f5c`, `8b2fb91`): the example picker painted under Undo and Redo on narrow windows, the minimap
  stayed visible below 900 px, the canvas was not refitted after the results dock opened (nodes ended under the dock), and the canvas buttons covered a
  node. A second comparison right after generating the baselines matched 0.000% on all 16 captures.

Still not covered: other browsers and operating systems (baselines are only comparable on the kind of machine that produced them), the serial studio
and Lab at these sizes, the collaboration shell in the visual baselines (only the browser suite looks at it), and owner sign-off. Known cosmetic issue:
at 800 px wide the last top-bar label ("Result") is clipped.
