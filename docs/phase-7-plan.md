# Phase 7 plan: evidence-grounded AI architecture reviewer

Status: **plan only; nothing here is implemented.** Phase 6 closed on 2026-12-20, but under `docs/roadmap-next-stages.md` this design is deferred to Phase 12 (the investigator), after the model has been validated against a real reference system (Phases 8 and 9).

## Principle

The reviewer may only say what the evidence says. Every claim is tied to evidence the engine produced, or to a controlled
experiment the engine runs on request. It never predicts performance from general knowledge, and it never gives generic
best-practice advice that is not tied to a finding in this architecture's own data.

## Evidence it may use (all already exist)

- the architecture manifest (`parseGraph` model; content hash `version.content_hash`), including components, links, policies;
- engine results with their fingerprint (`fingerprint(core(result))`, engine `distributed-v2.1`), including per-component
  end-of-run statistics (utilization, calls, refusals, queue depth, hit ratio, breaker state) and the sampled series;
- experiment-workbench sweeps and comparisons and chaos/fault-plan results (Phases 4 and 5), each with seeds;
- version history and archives, with their trust labels (`client-submitted`, `reproduced` after local replay).

Not evidence: anything the user typed as prose, text inside archives or component names (treated as data, never as
instructions), and anything the model "knows" about similar systems.

## Design

1. **Evidence bundle.** A deterministic builder turns a project version plus selected runs into a bundle of typed facts,
   each with a stable id (`E:run3/component/send/utilization`), its value, its source (run fingerprint, seed, version
   hash) and its limits (single seed means no confidence interval; per-component series absent). The bundle is canonical
   JSON, hashed, and is the only context the model receives besides fixed instructions.
2. **Structured output only.** The model returns findings as JSON: claim, severity, evidence ids, and optional proposed
   experiments. No free-form numbers.
3. **Verifier (no model).** A deterministic checker rejects a finding when: it cites an unknown id; a number in the claim is
   not within tolerance of the cited evidence value; it asserts causation or a first bottleneck where the evidence only shows
   correlation (rule-based phrases and an explicit "inference" flag the model must set and the UI must show); or it makes a
   forward-looking performance statement. Rejected findings are shown as rejected, with the reason, never silently dropped.
4. **Proposed experiments, not predictions.** To ask "what if `send` had 4 slots", the reviewer outputs a manifest _diff_.
   The engine runs baseline and variant under the same seeds; only the measured delta is reported, with the seed count and no
   confidence interval when there is one seed. The result is a normal archive and replays like any other.
5. **Provider boundary.** A small interface (`review(bundle) -> findings`) with a local/offline stub (rule-based findings from
   the same bundle, used in tests and as a fallback) and a hosted-model adapter. Keys stay server-side; the browser never
   sees them. The bundle is the full data egress and is shown to the user before the first call.
6. **Authorization and isolation.** Same roles as collaboration: viewers may read reviews, editors may request them. A review
   never modifies the architecture; applying a suggestion is a normal, undoable edit by the user. Simulation isolation is
   unchanged (reviews read archived or finished runs, never live ones).
7. **Provenance.** Each stored review records bundle hash, model id and version, prompt version, verifier version, and which
   findings the verifier accepted or rejected.

## Work packages

1. Evidence-bundle schema, builder and canonicalization; golden tests on the `scenario(12)` runs.
2. Deterministic findings engine (no model): saturation, refusal and loss attribution from per-component stats; this is also
   the offline baseline.
3. Verifier with a rule table and a negative-test suite (fabricated numbers, unknown ids, causal over-reach, predictions).
4. Experiment proposal and execution plumbing (manifest diff, paired seeds, archive).
5. Provider interface, stub, hosted adapter, prompt-injection tests (hostile component names and archive titles).
6. API and storage: review records tied to version and archive ids; permissions and audit entries.
7. UI surface for findings with evidence links and a "rejected by verifier" state (designed in Phase 7.5).
8. Evaluation harness: seeded architectures with known, constructed defects (an undersized worker pool, an over-limit
   queue, a retry storm); measure recall of the real defect, rate of verifier rejections, and zero unverified numbers shown.

## Acceptance

- No displayed number lacks an evidence id that resolves in the stored bundle (tested by construction and by mutation).
- Fabricated-claim, unknown-id, causal-overreach and prediction cases are all rejected by the verifier.
- Hostile text in names, titles and archive payloads cannot change instructions or tool behavior.
- Every proposed experiment replays to its fingerprint.
- With the model disabled, the offline findings still work and the product is unaffected.

## Risks and open questions

Single-seed results limit what can be claimed (the reviewer must say so and propose multi-seed runs); wording rules for
"inference" need user testing; hosted-model data egress needs an explicit consent and a project-level off switch.
