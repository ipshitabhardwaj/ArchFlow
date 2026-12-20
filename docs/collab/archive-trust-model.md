# Archive trust model

Immutability is not validity and not authenticity. Four separate notions:

1. **Structural validation** - the server checks versions against a JSON Schema only.
2. **Semantic validation** - `parseGraph`/`@archflow/contracts`, run in the client and engine, never in the server.
3. **Content identity** - archives reference the exact version and engine (`distributed-v2.1`), carry a fingerprint
   (SHA-256 of canonical JSON of the result without trace), and `manifest_bound` says the payload manifest equals the
   referenced version document.
4. **Verified execution** - the server cannot run the engine, so every archive is `trust = client-submitted`. The UI
   labels it so and never says "server-verified".

"Replay and verify" re-runs the manifest locally, checks the stored result against the fingerprint, then the replay
against it. A match raises confidence for that machine only. A forged result under an honest fingerprint and a
fabricated fingerprint are both reported as mismatches (regression tests in `editor.integration.ts`).
