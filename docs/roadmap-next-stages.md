# Roadmap: phases 7.5 to 13

Status: written at the closure of Phase 6 (2026-12-20) as a plan. Progress since then is recorded per phase below (7.5 and 8) and in `docs/ROADMAP.md`; phases 9 to 13 are not started.

## Ordering principle

ArchFlow today is a deterministic simulator with a verified collaboration layer. Its simulation results are internally
consistent (same manifest and seed, same fingerprint), but **no result has yet been compared with a real system**. Every
later claim that a prediction is "accurate", an optimization is "better" or a finding is "true" depends on closing that
gap. The order below therefore puts empirical grounding (8, 9) before automation built on top of the model (10, 11, 12),
and production hardening last (13). Where an earlier phase can use an item that is cheap to add, it is listed there
(for example secret scanning in CI belongs to Phase 10, not 13).

Rules that apply to every phase:

- No metric, accuracy figure, benchmark or screenshot is reported unless the command that produced it is recorded with
  its output, on named hardware, from a named commit.
- Every phase states what it does **not** claim. A phase passes only within its written scope.
- Windows-executed, CI-executed and sandbox-executed evidence are labelled separately (see Phase 6 report, section 22).
- Determinism, canonical hashing, immutable versions, archive integrity and authorization are invariants, not features:
  a change that weakens them is rejected, not traded off.

Relation to the earlier plan: `docs/phase-7-plan.md` (evidence-grounded AI reviewer) is **not started**. Under this roadmap
its design is kept and moves to Phase 12, after the model has been validated, because a reviewer that reasons over an
unvalidated model only repeats the model's errors fluently. This reordering is a proposal for the owner to confirm.

## Summary

| Phase | Name                                                   | Depends on          | Main risk it retires                                       |
| ----- | ------------------------------------------------------ | ------------------- | ---------------------------------------------------------- |
| 7.5   | UI visual acceptance and remaining polish              | 6                   | UI defects visible in real-browser screenshots             |
| 8     | Empirical validation against reference infrastructure  | 6 (7.5 for UI only) | "The simulator may not resemble reality"                   |
| 9     | OpenTelemetry ingestion and model calibration          | 8                   | "Parameters are guessed, not measured"                     |
| 10    | Architecture regression testing and CI integration     | 8, 9 (partial: 8)   | "Changes silently degrade an architecture"                 |
| 11    | Automated optimization and failure discovery           | 8, 9, 10            | "Search exploits model error instead of finding real wins" |
| 12    | Evidence-grounded autonomous architecture investigator | 8, 9, 11 (10)       | "An LLM asserts claims the data does not support"          |
| 13    | Production hardening, external validation, deployment  | all                 | "Works on one laptop for its author"                       |

---

## Phase 7.5: UI visual acceptance and remaining polish

**Objectives.** Turn the Direction D redesign from "builds and passes unit/contrast tests" into "accepted by inspecting it
in real browsers". The Windows screenshots committed with Phase 6 already show defects (see Known issues), so this phase starts
from evidence, not from the earlier belief that the layout defects were fixed.

**Known issues observed in the Windows screenshots (2026-12-20, Chrome 159):**

- The zoom control renders as a large empty white panel and the minimap panel is oversized with the graph clipped inside it
  (`02-owner-opened.png`, `10-viewer-readonly.png`, `13-isolated-run.png`).
- In the Experiment archives drawer the table content is clipped at the drawer's left edge and the provenance text is cut at
  the right (`15-archive-verified.png`); the text is present in the DOM (the suite asserts it) but not fully readable.
- The access-ended page is unstyled relative to the rest of the product (`17-revoked.png`).
- Collaboration cursors and the presence label overlap node content (`10-viewer-readonly.png`).
- Remaining surface list: `docs/ui-migration-plan.md` (Lab tabs restructure is still pending).

**Scope.** Fix the issues above and any found by the review; complete the pending Lab restructure; keyboard and focus
review of every dialog and drawer; light and dark themes; 1280, 1440 and 1920 px widths and a 125 % Windows scale factor.

**Dependencies.** Phase 6 (the collaboration screens are the main surfaces).

**Acceptance criteria.**

1. Each surface in `docs/ui-migration-plan.md` has a screenshot taken in a real browser at the three widths in both themes,
   committed with the exact command, browser version and commit hash that produced it.
2. No clipped, overlapping or unreadable element in those screenshots (reviewed by the owner against a written checklist,
   not by the author alone).
3. The browser suite and the existing contrast, token and contract tests still pass; no assertion is weakened.
4. A visual regression baseline exists and a deliberate one-pixel-class change to a token is caught by it.

**Status against these criteria (2026-12-29).**

1. **Not met.** Visual baselines exist for the distributed studio only (idle and after a run, 1440x900, 1024x768, 800x600, and 1280x720 at 125% scale,
   both themes; `docs/visual-baselines/`). The other surfaces in `docs/ui-migration-plan.md` (serial studio, Lab, sign-in, projects, share, archives, access-ended)
   have no baselines; the browser suite captures some of them at one width.
2. **Open.** Reviewed by the author against the images only; no owner checklist sign-off yet. Review found and fixed eight layout defects (see
   `docs/collab/phase-6-report.md` section 23.5). One known cosmetic issue remains: at 800 px the "Result" top-bar label is clipped.
3. **Met** on Windows, Chrome (browser suite all steps, persistence 29/29) and in the sandbox (313 unit tests, typecheck, prettier). No assertion was weakened.
4. **Partly met.** A baseline and a compare mode exist and an immediate re-run matched 0.000% on all 16 captures. That a deliberate small token change is caught has
   **not been demonstrated yet**.

**Verification methodology.** Screenshot capture script (Playwright, pinned browser version) runs on the Windows machine;
pixel comparison against committed baselines with a stated tolerance; owner sign-off recorded per surface. Layout assertions
(bounding boxes of minimap, controls, drawers inside the viewport) are added to the browser suite so these defects fail a test
rather than a review.

**Non-goals.** New features, new surfaces, theming beyond light/dark, mobile layouts, any engine change.

---

## Phase 8: Empirical validation against real reference infrastructure

**Objectives.** Measure how far the simulator's predictions are from a real system, and publish the answer including where
it is wrong. This phase decides what ArchFlow is allowed to claim.

**Scope.**

- A small, fully reproducible **reference system** built from real components in containers: a load generator, a reverse
  proxy or load balancer, a stateless application tier with a bounded worker pool, a PostgreSQL database, a cache and a
  queue with a worker. Source, versions and resource limits are committed.
- Ten to fifteen experiments on it: a load sweep across the saturation point, cache hit-ratio changes, a worker-pool resize,
  a dependency slowdown, a retry/timeout configuration, a breaker trip, a queue backlog.
- The same experiments expressed as ArchFlow manifests with parameters taken from **isolated component measurements**
  (service-time distributions, pool sizes, hit ratios), not fitted to the end-to-end result being compared.
- A comparison report: predicted versus measured throughput, latency percentiles, saturation point, error rate, with
  intervals from repeated real runs.

**Dependencies.** Phase 6. No UI dependence.

**Acceptance criteria.**

1. The reference system and every experiment re-run from one documented command on a stated machine class; at least five
   repetitions per condition, run-to-run variance reported.
2. Metrics, tolerances and the train/holdout split are written down **before** the comparison is run (pre-registration in
   the repository, with the commit that holds it earlier than the results).
3. A table of prediction error per metric per experiment, with measured confidence intervals. The report states which
   behaviours the model reproduces (for example the position of the saturation knee), which it reproduces only
   qualitatively, and which it does not (expected: tail latency under contention, GC pauses, kernel and network effects).
4. Every discrepancy is classified as parameter error, missing mechanism or measurement artefact; each missing mechanism
   becomes a tracked item and is not patched in silently.
5. The product's documentation and UI claims are changed to match the measured validity envelope.

**Verification methodology.** Hardware and OS fingerprint recorded with each run; load generator verified for coordinated
omission (open-loop arrivals); warm-up and steady-state windows defined in advance; seeds recorded on the simulation side;
holdout experiments are not used for any tuning; a second person re-runs at least one experiment on another machine
(otherwise the result is labelled single-machine). Negative results are published.

**Non-goals.** Claiming accuracy for topologies, hardware, cloud providers or workloads that were not measured; automatic
calibration (Phase 9); cloud-scale or multi-region validation; tuning the engine to make the numbers look better without
recording what changed.

---

## Phase 9: OpenTelemetry ingestion and model calibration

**Objectives.** Let a real system's telemetry produce a model whose parameters are measured and whose uncertainty is stated.

**Scope.**

- OTLP ingestion (file and endpoint) for traces and metrics into a documented intermediate form; no raw span attributes are
  stored beyond what the mapping needs, and a redaction step runs before storage.
- Topology inference from traces (service graph, call fan-out, retries visible in spans) as a **proposal** the user edits,
  never silently applied.
- Parameter estimation: service-time distributions, concurrency limits where observable, cache hit ratios, error rates,
  arrival process, with credible or confidence intervals and an explicit "not identifiable from this data" outcome.
- Calibration quality report: fit on one time window, evaluation on held-out windows, using the same error metrics as Phase 8.

**Dependencies.** Phase 8 (metrics, validity envelope and the reference system as the first ingestion test source).

**Acceptance criteria.**

1. Ingestion round-trips the reference system's telemetry from Phase 8; the inferred topology matches the known one, with
   the mistakes listed.
2. Calibrated models predict held-out windows within the tolerances pre-registered in Phase 8; where they do not, the report
   says so and the model is marked uncalibrated for that metric.
3. Parameters with insufficient data are reported as unidentified, not defaulted silently.
4. A calibration is an immutable, hashed artefact tied to the telemetry window, tool version and manifest; replaying the
   calibration on the same input reproduces it byte for byte.
5. Malformed, hostile and very large inputs are rejected or bounded (size, cardinality, time) with tests.

**Verification methodology.** Synthetic telemetry from the simulator with known parameters (recovery test: do we get the
parameters back, with calibrated interval coverage); the Phase 8 reference system as real data; fuzzing of the parser;
interval coverage checked empirically over many synthetic datasets.

**Non-goals.** A vendor-specific agent or collector; continuous production monitoring or alerting; log or profile
ingestion; automatic model changes without user acceptance; storing customer telemetry beyond the stated retention.

---

## Phase 10: Architecture regression testing and CI integration

**Objectives.** Make architecture a tested artefact: a pull request that changes an architecture file is checked against
stated expectations, with a verdict that can be trusted not to flake.

**Scope.** A text format for architectures and expectations (for example "p99 below X ms at Y req/s with these faults");
a CLI and a CI action that run them deterministically; baselines stored as immutable archives; a diff report (configuration
diff from the Lab, metric diff with uncertainty); repository hygiene gates pulled forward from Phase 13 (secret scanning,
dependency audit).

**Dependencies.** Phase 8 (so the thresholds mean something); Phase 9 optional (expectations may reference calibrated
models).

**Acceptance criteria.**

1. The same commit gives the same verdict on Linux, Windows and macOS runners (fingerprint-equal results).
2. A threshold is only failed when the difference exceeds the simulator's own measured seed-to-seed variance; the tolerance
   is derived from data, documented, and a regression injected on purpose is caught while a no-op refactor is not.
3. False-positive rate measured over at least 200 CI runs of unchanged code (target and result stated).
4. Verdicts always link to the archive that reproduces them.

**Verification methodology.** Mutation testing of the expectations (inject known regressions of several sizes, record the
detection rate by size); repeated-run flake measurement; cross-platform matrix in CI.

**Non-goals.** Gating on real production metrics; a hosted CI service; auto-fix of failures; claims about regressions smaller
than the measured noise floor.

---

## Phase 11: Automated architecture optimization and failure discovery

**Objectives.** Search the design and fault spaces for better configurations and for failure modes a person would not try,
**without mistaking model error for discovery**.

**Scope.** Constrained multi-objective search over declared knobs (pool sizes, timeouts, retry budgets, cache size) with
cost and SLO constraints; fault-space exploration (combinations, timing and ordering of faults, retry storms, metastable
states) with shrinking to a minimal reproducing plan; every result is an experiment with a seed and fingerprint.

**Dependencies.** Phases 8, 9 and 10.

**Acceptance criteria.**

1. Search budgets are explicit; every reported optimum is re-run on fresh seeds not used during the search and reported
   with an interval; improvements inside the noise floor are not reported as improvements.
2. A search that exploits an inaccurate region of the model is detected: candidates outside the Phase 8 validity envelope
   are flagged, and at least the top results are re-measured on the reference system.
3. On a seeded benchmark (known-bad configurations and planted failure modes on the reference system) the discovery rate
   and false-discovery rate are measured and published.
4. Each discovered failure shrinks to a minimal fault plan that replays deterministically.

**Verification methodology.** Planted-defect benchmark; comparison against random and grid search baselines at equal budget;
real-system confirmation of a sample of recommendations on the Phase 8 rig, reporting how many held.

**Non-goals.** Optimizing outside the validated envelope without a visible warning; automatic application of changes to real
infrastructure; guarantees of global optimality; chaos injection into production.

---

## Phase 12: Evidence-grounded autonomous architecture investigator

**Objectives.** An agent that investigates a question ("why does p99 degrade after this change?") by running experiments,
and reports only what the evidence supports. This is the Phase 7 reviewer design (`docs/phase-7-plan.md`) extended to
multi-step investigation.

**Scope.** Evidence bundles with stable ids; structured findings; a deterministic verifier that rejects uncited or
unsupported claims; the agent may only act through the engine's own experiment interface under a compute budget; full
transcripts stored and replayable; archive and prompt text treated as data, never as instructions.

**Dependencies.** Phases 8, 9, 11 (and 10 for regression questions). Needs an LLM provider and its cost model.

**Acceptance criteria.**

1. Every finding cites evidence ids; the verifier rejects a finding with a missing id, a number not present in the cited
   evidence, or a causal claim without a controlled comparison. Tested with adversarial fixtures, including prompt
   injection inside archive and component names.
2. On a held-out set of architectures with planted, known root causes (including some with no defect), measured precision,
   recall and abstention rate are published, with the model version and the number of trials.
3. Investigations are reproducible from the stored transcript and seeds, or the transcript states which step is not
   (model sampling).
4. Hard limits on experiments, wall time and cost; behaviour at the limit is a stated "inconclusive", not a guess.

**Verification methodology.** Planted-fault evaluation set with a pre-registered scoring rubric; blind comparison against a
non-LLM baseline (rule-based checks over the same evidence); adversarial test suite; human expert review of a sample.

**Non-goals.** General architecture advice not tied to this system's data; predicting performance from model knowledge;
autonomous changes to real systems; claims of reliability beyond the evaluation set.

---

## Phase 13: Production hardening, external validation and deployment

**Objectives.** Make the system fit to run for people other than its author, and have someone else check it.

**Scope.** Threat model and external security review; TLS and secret management (no secrets in images or repositories,
rotation procedure); horizontal scaling of the collaboration service (presence, rate limits and document ownership are
process-local today); backup and restore drills for PostgreSQL and archives with a measured restore time; migrations with
rollback; observability of ArchFlow itself and SLOs; capacity and soak tests on named hardware; accessibility audit
(WCAG 2.2 AA) by someone other than the author; multi-browser and multi-OS verification (the suite has only run in
Chrome on Windows); documented release and upgrade process.

**Dependencies.** All earlier phases.

**Acceptance criteria.**

1. An external reviewer's security findings are published with their disposition; no open critical or high finding.
2. A restore drill from backup recovers a project, its versions and archives and replays the archives to the same
   fingerprints; the measured recovery time is recorded.
3. A soak and capacity test states the sustained concurrent-editor count, latency and error rate on named hardware, and the
   point at which it degrades.
4. Browser suite and persistence workflow pass in CI on a clean machine for each supported browser and OS.
5. At least one external user completes an architecture-design and validation task without the author's help; their
   problems are recorded.

**Verification methodology.** Independent penetration test; chaos testing of ArchFlow's own services; fresh-machine install
from documentation only; recorded drills; public changelog and an explicit list of supported and unsupported configurations.

**Non-goals.** Multi-tenant SaaS operation or billing; compliance certifications; uptime guarantees; support for
Internet Explorer-class browsers or untested platforms.
