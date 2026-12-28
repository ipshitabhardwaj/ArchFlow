# ArchFlow engineering guide

A guide for a developer who wants to understand this codebase well enough to change it, debug it and extend it
without breaking its guarantees. It teaches how the system works and why; it is not a feature list. Every claim names
the file and function that implements it, so you can check it. Where the guide says "observed", the number came from
running the code described, on engine `distributed-v2.1`.

How to use it: read sections 1 to 3 once, then work through a section's exercises before reading the next. The exercises
are small programs and experiments. Do them. The guide is deliberately incomplete where reading the code is the better
teacher; those places say so.

- [0. Setup and ground rules](#0-setup-and-ground-rules)
- [1. The system in one page](#1-the-system-in-one-page)
- [2. Contracts: the trust boundary](#2-contracts-the-trust-boundary)
- [3. The serial engine: a discrete-event simulator from first principles](#3-the-serial-engine)
- [4. The mathematics, and how the repository checks it](#4-the-mathematics)
- [5. The distributed engine](#5-the-distributed-engine)
- [6. Determinism, fingerprints and replay](#6-determinism-fingerprints-and-replay)
- [7. Collaboration: CRDT document, protocol and service](#7-collaboration)
- [8. Backend: identity, versions, archives, trust](#8-backend)
- [9. The web application](#9-the-web-application)
- [10. Verification: what each gate proves and what it cannot](#10-verification)
- [11. Defects found in this project, and what each teaches](#11-case-studies)
- [12. Design decisions and tradeoffs](#12-design-decisions-and-tradeoffs)
- [13. Known limitations](#13-known-limitations)
- [14. Capstone exercises](#14-capstone-exercises)

---

## 0. Setup and ground rules

Prerequisites: Node 22, pnpm (via `corepack`), and for the backend Python 3.12 with PostgreSQL. Commands used below run
from the repository root.

```
corepack pnpm install
corepack pnpm build        # builds contracts, engine, collab, services/collab and the web app
corepack pnpm test         # unit tests (vitest)
```

Packages resolve each other through their built output: tests and scripts import `@archflow/*` from `dist/`. **After
editing anything under `packages/` or `services/`, rebuild (`pnpm kernel`, or `npx tsc -p packages/<name>`) before running
tests, or you will test stale code.** This is the most common source of "my change did nothing".

Exercise scripts: create a folder `scratch/` at the repository root (it is git-ignored) and run `node scratch/x.mjs`.
Node resolves `@archflow/*` from the root `node_modules`, so no extra setup is needed.

Three rules the code is built around. Learn them now; most design choices follow from them.

1. **Determinism.** Same manifest and seed give a byte-identical result. Nothing in the engine reads the wall clock, the
   global random generator, object iteration order that is not specified, or I/O.
2. **Untrusted input is validated at every boundary** (file import, network, CRDT update), by code that does not trust the
   sender to be our own client.
3. **Claims carry their evidence.** A stored experiment says it is `client-submitted`; confidence comes only from
   re-executing it. Documentation and UI never say more than a test or a run established.

---

## 1. The system in one page

```
 browser (apps/web)                                       server side
 ┌─────────────────────────────────────────┐   cookies   ┌───────────────────────────┐
 │ React UI  ── editor.ts / GraphStudio.tsx│────HTTPS───▶│ FastAPI  backend/archflow_api│
 │   │ manifest (JSON)                     │             │  auth, projects, versions, │
 │   ▼                                     │             │  archives, audit, internal │
 │ Web Worker: simulation.worker.ts        │             │  /internal/v1/* (secret)   │
 │             distributed.worker.ts       │             └──────────┬────────────────┘
 │   └─ @archflow/simulation-engine        │                        │ PostgreSQL
 │ useCollab ── @archflow/collab (client)  │──WebSocket─▶ services/collab  (Yjs rooms) ─┘
 └─────────────────────────────────────────┘  /collab/ws     redeem ticket, persist updates
```

| Path                                           | Responsibility                                                                                                                          | Key entry points                                                                                                                           |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/contracts`                           | Schemas (Zod), validation, the example scenarios. The only place that decides what a valid architecture, workload or manifest is.       | `parseManifest`, `parseGraph`, `parseChaos`, `scenario()`                                                                                  |
| `packages/simulation-engine`                   | The two simulators. Pure: input JSON in, result object out.                                                                             | `Simulation` (serial, `index.ts`), `Distributed` (`distributed.ts`), `Infrastructure` (faults, `infrastructure.ts`), `Scheduler`, `Stream` |
| `packages/collab`                              | The shared document model on Yjs, the wire protocol, the editor binding, placement, archive replay. Runs in browser and in the service. | `doc.ts`, `bind.ts`, `placement.ts`, `protocol.ts`, `client.ts`, `replay.ts`                                                               |
| `services/collab`                              | WebSocket service: authenticates, joins rooms, validates, persists.                                                                     | `server.ts` (`CollabServer`, `Room`), `backend.ts`                                                                                         |
| `backend`                                      | HTTP API, identity, authorization, immutable versions and archives, audit log.                                                          | `archflow_api/routers/*`, `security.py`, `config.py`, `models.py`                                                                          |
| `apps/web`                                     | The product UI.                                                                                                                         | `GraphStudio.tsx` (distributed), `Studio.tsx` (serial), `collab/Shell.tsx`, `lab/Lab.tsx`, `workspace.tsx`, `tokens.css`                   |
| `scripts`                                      | Verification and evidence generators (analytical checks, mutation harnesses, browser suite, persistence workflow).                      | `analytical.mjs`, `tandem.mjs`, `mutations.mjs`, `collab-browser.mjs`, `compose-persistence.mjs`                                           |
| `tests`, `backend/tests`                       | Unit, integration (real sockets and PostgreSQL) and contract tests.                                                                     | `tests/integration/*`, `tests/browser-contract.test.ts`                                                                                    |
| `docs/adr`, `docs/architecture`, `docs/collab` | Decisions, per-subsystem notes, the phase reports with their evidence.                                                                  | `docs/adr/001..007`, `docs/collab/phase-6-report.md`                                                                                       |

Two engines exist because the project began with a serial pipeline (client then a chain of stations; `semantics:
"serial-v1"`) and grew a graph engine (`semantics: "distributed-v2"`). They share `Scheduler`, `Stream`, `Latencies` and
the determinism rules but have separate schemas. The serial engine is small enough to read completely in an afternoon,
which is why this guide starts there.

---

## 2. Contracts: the trust boundary

Read `packages/contracts/src/index.ts` and `distributed.ts` first. Everything the engine receives has passed through them.

- **Strict schemas.** Nodes are `z.strictObject` unions discriminated by `kind` (`graphNode` in `distributed.ts`). Unknown
  fields are errors, not ignored: an ignored field is a field whose meaning silently differs between versions.
- **Graph invariants** are enforced in code, not in the schema, because they are about relations. In the serial model,
  `checkGraph` (`index.ts`) requires exactly one client, no branches or merges (each node has at most one outgoing and one
  incoming edge), no cycles (including disconnected ones, found by walking `next` pointers with a `visited` set so each
  path is walked once), and no unreachable nodes. In the distributed model, `parseGraph` throws `Unreachable <id>` for a
  component nothing routes to; this exact behaviour once made the browser suite fail in a way that looked like a UI bug
  (section 11).
- **Size and budget limits** are part of validity: `MAX_BYTES` (256 KiB of JSON text, checked in characters first and
  UTF-8 bytes second so a huge string is rejected cheaply), and an admission rule in `parseManifest`: nominal arrivals
  `ratePerSecond × durationMs` must not exceed `maxEvents × 1000`. The reason is that a manifest is a program for the
  engine; a validator that lets through an unbounded one is a denial-of-service endpoint.
- **Immutability.** `parseManifest` returns `freeze(manifest)`, a deep `Object.freeze`. The engine cannot mutate its own
  input, so the manifest stored beside a result is exactly what ran.
- **Serialization before parsing.** `Simulation`'s constructor does `parseManifest(encodeData(input))`. `encodeData`
  (`simulation-engine/src/index.ts`) hand-serializes only plain data: it refuses accessors, sparse arrays, symbol keys,
  excessive depth or width, and never calls `toJSON`. A hostile object cannot run code or change shape between validation
  and use. This is defence against a class of bug (time-of-check/time-of-use on a JavaScript object) that schema
  validation alone does not address.

**Exercise 2.1 (read).** In `checkGraph`, why is the cycle check a separate pass from the reachability check? Construct
a manifest where each passes but the other would fail. (Hint: a cycle of two nodes disconnected from the client.)

**Exercise 2.2 (write).** Add a test in `tests/` that `parseManifest` rejects a manifest whose `workload.source` is not the
client. Find the existing test for it first; if one exists, change the manifest so a _different_ line of `parseManifest`
fails, and confirm which message you get.

---

## 3. The serial engine

File: `packages/simulation-engine/src/index.ts` (class `Run`, class `Simulation`), `scheduler.ts`, `station.ts`,
`random.ts`, `metrics.ts`. Read them in this order; together they are about 700 lines.

### 3.1 The event loop

A discrete-event simulation keeps a priority queue of future events and repeatedly pops the earliest. Nothing happens
between events, so simulated time jumps. `Scheduler` is a binary min-heap keyed by `(atMs, sequence)`:

```ts
const earlier = (a, b) =>
  a.atMs < b.atMs || (a.atMs === b.atMs && a.sequence < b.sequence);
```

`sequence` is a counter assigned in `schedule()`. It is not decoration: two events at the same instant must be ordered
by something stable, or the order of ties would depend on heap internals, and the "same input gives the same output"
promise would break. The mutation harness proves the tie-break is tested: it flips `a.sequence < b.sequence` and some
test must fail (section 10).

`Run.advance()` handles one event. Read it slowly. Four things to notice:

1. **Capacity is reserved before randomness is drawn and before the event is popped.** It computes how many events this
   step will add (`needed`) and stops with reason `maxPending` if the heap would overflow, _then_ samples
   (`delivery`, `finish`), _then_ `heap.pop()`. A run that stops on a limit therefore stops in a clean state with no
   random numbers consumed for work that never happened. Reorder these and a limited run is no longer reproducible from a
   shorter limit.
2. **Warm-up.** `measured = t >= workload.warmupMs`. Counters exist twice: `global` (everything) and `window` (measured
   only). Statistics describe the window, so start-up transients do not bias them.
3. **Phases.** Each live request has a `Root` with `phase` `"network" | "waiting" | "active"`. Event kinds are
   `arrival`, `delivery` and `serviceCompleted`; the guard `Stale request event` fires if an event's request is not in the
   phase that event kind requires. It cannot happen unless the engine has a bug, which is the point of asserting it.
4. **Invariants checked every event.** After each event: station occupancy within bounds, and the conservation law
   `generated === live + completed + dropped + failed + cancelled`. A bug that loses or duplicates a request fails
   immediately at the event that caused it, not as a wrong average later.

### 3.2 Stations and time-integrated statistics

`Station` models `capacity` parallel servers (`workers` for an app, `connections` for a database) and a bounded FIFO.
`enqueue` throws on overflow and `dequeue` on underflow; the caller must have checked. The FIFO is an array with a head
index that is compacted when more than half is dead (`this.head * 2 >= this.fifo.length`), which makes dequeue O(1)
amortized without `Array.shift`.

The statistics are **time integrals**, not samples. `integrate(now)` adds `active × dt` to `busyArea`,
`(capacity − active) × dt` to `idleArea` and `depth × dt` to `queueArea`, then moves `last` to `now`. It must be called
_before_ any state change at time `now`, so each interval is charged to the state that held during it
(`advance()` calls `s.integrate(t)` before changing `s`). Then:

- utilization = `busy / (busy + idle)` (the time-average number of busy servers over capacity), and the comment in
  `report()` explains why `idle` is integrated separately instead of computed as `capacity·elapsed − busy`: rounding can
  push the subtraction above 1 at saturation;
- mean queue depth = `queueArea / elapsed`;
- mean population = `(queueArea + busyArea) / elapsed`, the time-average number of requests at the station, which is the
  `L` of Little's law (next section).

### 3.3 Randomness

`random.ts` is the whole generator.

- `streamSeed(key)` is the 32-bit FNV-1a hash of a string.
- `Stream.uniform()` is a small 32-bit generator of the Mulberry family (additive constant `0x6d2b79f5` followed by an
  integer mixing step). It returns `((x >>> 0) + 0.5) / 2^32`, so the value lies strictly inside (0, 1) and `log` never
  sees 0.
- `Stream.exponential(mean)` is **inverse-transform sampling**: if `U` is uniform on (0,1), `−m·ln(1−U)` is exponential
  with mean `m`. The code uses `Math.log1p(-u)`, which is accurate when `u` is tiny, and throws if the sample is not a
  positive finite number.
- `streams(m)` gives every node its **own** stream, seeded from `"<seed>/<arrival|service>/<node id>"`, and throws
  `Stream collision` if two nodes hash to the same state.

Why one stream per node and role? Draws made by one node then cannot depend on how many draws another node made. Adding a
component, or a retry, does not shift everyone else's random numbers, so a change in a result can be attributed to the
change you made and not to a reshuffled generator. It also makes tests local.

A cost worth knowing: the state is 32 bits, so each stream has period at most 2^32 and distinct seeds can collide.
Collision is detected (the thrown error) rather than silently producing correlated streams. Whether 2^32 is enough for
the longest permitted run is a question you can answer from the limits; see exercise 3.3.

### 3.4 Results

`Run.result()` assembles the output. `Latencies.summary()` computes percentiles by the **nearest-rank method**:
`sorted[ceil(p·n/100) − 1]`. It is simple, never interpolates (so every reported latency was actually observed) and has
the well-known property that p99 of 50 samples is the maximum. `canonical(result)` serializes with sorted keys; that string
is the input of every hash in the system.

### Exercises for section 3

**3.1 (run).** Read `scripts/analytical.mjs` and run `node scripts/analytical.mjs --check`. It compares the engine with
closed-form queueing results (section 4). Break the engine on purpose: in `packages/simulation-engine/src/station.ts`
change `this.busyArea += this.active * dt` to `... += dt`, rebuild (`npx tsc -p packages/simulation-engine`) and run it
again. Observed: the script exits non-zero with 15 of 48 checks failing (utilization and population checks, which depend on the busy integral; the latency checks that do not use it still pass). Work out which are which before you look. Restore the line.

**3.2 (mutation).** Run `node scripts/mutations.mjs`. Open `scripts/mutations.mjs` and read the list of mutants. For
mutant `"Math.ceil" → "Math.floor"`, work out by hand which percentile of which sample size changes, then find the test
that kills it.

**3.3 (estimate).** Using `limits.maxEvents` in the schema and the fact that each station draws one sample per service,
bound the number of draws a single stream can make in one run. Compare with 2^32. Is a collision _within_ a stream (the
generator cycling) possible inside the limits?

**3.4 (extend).** Add a `p90Ms` field to `Latencies.summary()`. List every place the shape of the result is consumed (start
with `grep -rn p95Ms`): the contracts, the UI, the docs, the committed evidence files. Notice how many places you touch
for one number; that is the cost of a result schema that is part of a stored, hashed record.

---

## 4. The mathematics

The simulator is trustworthy only to the extent it reproduces known answers. This section gives the formulas and says
where the repository checks them.

**Poisson arrivals.** Inter-arrival gaps are exponential with mean `1000/ratePerSecond` ms (`Run.nextArrival`,
`arrivals === "poisson"`).

**Little's law.** For a stable system, `L = λ·W`: mean number in system equals throughput times mean time in system.
`Station.report` gives `L` (`meanPopulation`) from time integrals and the engine independently measures `W`; the checks
in `scripts/analytical.mjs` compare both with theory.

**M/M/1.** One server, rate `μ`, arrival `λ`, `ρ = λ/μ < 1`. Mean time in system `W = 1/(μ − λ)`, mean wait in queue
`Wq = ρ/(μ − λ)`, `P(wait) = ρ`. See the `c === 1` branch of `reference()` in `analytical.mjs`.

**M/M/c (Erlang C).** `c` servers, `ρ = λ/(cμ)`. The probability an arrival must wait is
`P_wait = T / (T + Σ_{k<c} a^k/k!)` with `a = λ/μ`, `T = (a^c/c!)·1/(1−ρ)`, and `Wq = P_wait / (cμ − λ)`. `reference()`
builds the normalization with a running product (`term *= lambda / (mu * k)`) to avoid computing factorials, then adds the
geometric tail at `c`. Reading that function and re-deriving it from the birth-death balance equations is the best single
exercise in this section.

**Tandem (Jackson) networks.** A line of M/M/1 stations fed by Poisson arrivals behaves, by Burke's theorem, like
independent M/M/1 stations: expected time in system is the sum of `1/(μᵢ − λ)`. `scripts/tandem.mjs` runs four rate
vectors with `λ = 60`; for `[100,100,100]` the expectation is `3/(100−60) = 75 ms`.

**What a stochastic comparison can and cannot show.** The checks report a mean and a standard error. A simulated mean
within a few standard errors of theory is evidence; it is not proof, and a long run is required for a tight interval
because queueing statistics are autocorrelated. Look at how the script chooses run lengths before trusting its tolerance,
and read `docs/audits/` for the written limits.

**Ramp arrivals (distributed engine).** For a ramp segment the rate rises linearly, `r(t) = r₀ + s·t`. The `k`-th arrival
time `τ` (ms from the segment start) solves the integral of the rate equal to `k`: `(r₀τ + sτ²/2)/1000 = k`. The code
(`Distributed.arrivals`, `s.kind === "ramp"`) uses the numerically stable form of the quadratic root,
`τ = 2000k / (r₀ + √(r₀² + 2000·s·k))`, which stays accurate as `s → 0` instead of cancelling. If the discriminant is not
positive (a falling ramp that has reached zero rate) the segment ends.

**Key skew.** `key = floor(U^skew · keys)` (`Distributed.generate`). For `skew > 1` mass concentrates on low keys:
`P(key = 0) = P(U^skew < 1/keys) = (1/keys)^(1/skew)`. With 100 keys and skew 2 that is 0.1: one key in ten.

**Retry back-off with jitter.** The delay before retry `n` is `min(cap, base·2ⁿ)·(1 − jitter·U)`
(`Distributed.attempt`). Jitter in `[0, 1]` shortens the delay by up to that fraction, which de-synchronizes clients that
failed at the same moment.

**Token bucket.** `tokens = min(burst, tokens + Δt·refill/1000)`; admit if `tokens ≥ cost` (the `bucket` branch of
`Distributed.call`). The collaboration service uses the same recurrence in `Bucket` (`services/collab/src/server.ts`) with
capacity twice the per-second rate.

**Exercise 4.1 (derive).** Derive the stable ramp formula from the quadratic. Then evaluate both forms in floating point
for `s = 1e-12`, `k = 10`, `r₀ = 100` and compare. Which is wrong, and by how much?

**Exercise 4.2 (verify).** With `scripts/analytical.mjs` as a template, write a check for an M/M/2 station at `ρ = 0.9`.
Predict first whether the engine's mean wait will converge faster or slower than at `ρ = 0.5`, then measure the standard
error at both.

---

## 5. The distributed engine

File: `packages/simulation-engine/src/distributed.ts` (class `Distributed`, about 880 lines), with `infrastructure.ts`
(faults), `models.ts` and `trace.ts`.

### 5.1 Callbacks instead of event kinds

The serial engine has three event kinds and a big `if`. The graph engine would need a combinatorial number of kinds
(timeouts, retries, deadlines, refills, breaker cooldowns, queue redelivery...). Instead `after(delay, action)` stores a
closure in `actions: Map<id, () => void>` and schedules a generic `"delivery"` event carrying only the id; `batch()` pops
an event and runs its closure. The heap and the determinism rules are unchanged; the _meaning_ of an event lives in the
closure. The tradeoff: events are no longer inspectable data (you cannot serialize the heap mid-run), but the code reads
as the story of a request.

### 5.2 One request's life

`generate()` creates a root with a key (skewed, 4.), a read/write class, and calls `attempt(c)`. `attempt` is the client's
policy: it schedules an optional **deadline** for the whole root and, per attempt, an optional **timeout**, then calls
`call(ctx, source, finish)`. `call()` is a function of the target node's `kind` (the long `if` chain from `balance`
through `fan`): app/external/sql go through `serve()` (admission to `slots`, a bounded queue of `waiting`, otherwise
`rejected`), `cache` consults an LRU with expiry, `bucket` is a token bucket, `breaker` is a three-state machine,
`queue` models a background job queue with acknowledgement and redelivery, `fan` forks.

Concepts to understand before changing anything here:

- **Outcomes and double return.** Every `call` finishes exactly once with `success`, `failure`, `rejected`, `open` or
  `timeout`; `done` throws `Double return` otherwise. This is an invariant check that turns a subtle accounting bug into
  an immediate error.
- **Stale work.** When an attempt times out, the work it started is not cancelled (a real server does not know the client
  gave up). The context carries `expired()`; when a service finishes work whose caller has gone, the engine adds the
  service time to `wastedMs`. That number, relative to useful work, is the engine's measure of **amplification**: the
  retry-storm effect that makes an overloaded system slower because it is doing work nobody wants.
- **Breaker epochs.** A breaker records `epoch`, increments it on every transition, and ignores a completion whose
  remembered epoch is old (`if (epoch === s.epoch)`). Without it a request that started before the breaker opened could
  close it again when it finally returned.
- **Limits are outcomes, not crashes.** `pending`, `live`, `samples` and `traces` limits set `stop` to a reason; the result
  says why it stopped (`reason`). A run that hits `pending` is _incomplete_, and the UI and the fingerprint treat it as
  such.
- **Randomness roles.** The constructor creates seven streams per node: `arrival`, `key`, `class`, `duration`, `failure`,
  `route`, `jitter`. As in the serial engine, a change to retry jitter cannot perturb service durations.

### 5.3 Faults

`Infrastructure` (`infrastructure.ts`) interprets a chaos plan (`contracts/src/chaos.ts`, `parseChaos`): time-bounded
faults such as `disconnect`, `loss` and `delay` on links, `slow` and `errors` on services, and an outage of a cache with a fallback mode (see `Infrastructure.unavailable` and its use in the `cache` branch of `Distributed.call`). It owns
its own random streams (seeded from the same collision-checked set) so injecting a fault does not change the draws of the
healthy parts. `Distributed` consults it at fixed points (`travel`, `serve`, the cache and balance branches). A plan is
data, so a failure experiment is as reproducible as any other run.

### Exercises for section 5

**5.1 (observe).** Save as `scratch/obs.mjs` and run:

```js
import { scenario } from "@archflow/contracts";
import { Distributed } from "@archflow/simulation-engine";
const g = scenario(0);
const r = new Distributed(g).run();
console.log(g.nodes.map((n) => n.id + ":" + n.kind).join(" "), "seed", g.seed);
console.log(r.reason, r.window.roots, r.window.success, r.window.rejected);
```

Observed here: nodes `web:source api:app`, 2000 roots, 1248 successes and 734 rejections. Explain the numbers: what
are `api`'s slots, queue size and service time, and what offered load (the workload is a 400/s constant segment for 5 s)
makes about a third of requests rejected? The remaining 18 roots are unresolved at the end of the run; find the counters
that say so.

**5.2 (predict then test).** Raise the app's queue (`waiting`) tenfold. Predict what happens to rejections and to p99.
Run it. Then explain the result using Little's law: a longer queue converts rejections into waiting time, it does not
create capacity.

**5.3 (read).** Trace one request that times out and is retried, using `result.trace` (events have `op`, `root`, `attempt`,
`node`, `event`). Find where `wastedMs` increases. Why does the engine, not the client, record it?

**5.4 (modify safely).** Add a counter `breakerShortCircuits` that increments when a breaker answers `open`. Follow the
`mark(s, "blocked")` path to see how per-node measures reach the result, add the counter, find the tests that assert the
exact result shape, and update the documentation where measures are described. Then run `node scripts/replay-audit.mjs
--check` and read what it compares; why does adding a field to the result invalidate stored fingerprints, and what does
that imply for archived experiments made before your change?

---

## 6. Determinism, fingerprints and replay

The reproducibility promise is implemented in three layers.

1. **Canonical JSON.** `canonicalJson` (`packages/collab/src/doc.ts`) and `canonical` (`simulation-engine/src/index.ts`)
   sort object keys. JSON objects are unordered; hashing them requires choosing an order.
2. **Fingerprint.** `fingerprint(result)` in `packages/collab/src/replay.ts` is `SHA-256(canonicalJson(core(result)))`
   where `core` drops the event trace (bulky and derived from the same run). A fingerprint identifies _what was
   computed_, not who submitted it.
3. **Replay.** `replay(manifest)` re-executes with `Distributed`; `verifyArchive(payload)` does two checks in order:
   (1) the stored result hashes to the stored fingerprint, (2) re-running the stored manifest reproduces that fingerprint.
   Outcomes are `verified`, `mismatch` (with both hashes) or `invalid` (with a reason).

Why does replay run in the browser and not on the server? Because the server would have to run untrusted manifests and
the engine is CPU-bound JavaScript; the design (ADR 007, `docs/collab/archive-trust-model.md`) instead stores archives as
`client-submitted` and lets any viewer re-execute. The consequence, stated in the UI, is that a verdict is a statement
about _this replay on this machine_, not a server attestation. Replay also depends on the engine being deterministic across
JavaScript engines: it avoids anything implementation-defined, and `scripts/replay-audit.mjs` compares normalized runs.

**Exercise 6.1 (run).** Save and run (observed: `verified`, `mismatch`, `mismatch`):

```js
import { scenario } from "@archflow/contracts";
import { replay, fingerprint, verifyArchive } from "@archflow/collab";
const manifest = scenario(0);
const result = await replay(manifest);
const fp = await fingerprint(result);
console.log((await verifyArchive({ manifest, result, fingerprint: fp })).state);
const forged = structuredClone(result);
forged.window.success += 1;
console.log(
  (await verifyArchive({ manifest, result: forged, fingerprint: fp })).state,
);
const other = structuredClone(manifest);
other.seed = 43;
console.log(
  (await verifyArchive({ manifest: other, result, fingerprint: fp })).state,
);
```

The second `mismatch` is caught by check (1), the third by check (2). Construct a forgery that passes check (1) but fails
(2). Then construct one that passes both and say what it would take (answer: a different manifest that really produces
that result; the verification proves consistency, not that the manifest is the one the user designed, which is why the
server separately records `manifest_bound`, section 8).

**Exercise 6.2 (cross-platform).** Run `node scripts/replay-audit.mjs --check` and read how "normalized matches" are
defined. List two ways a different Node version could in principle change a fingerprint, and the line of engine code that
prevents each.

---

## 7. Collaboration

Read `docs/adr/006-collaboration.md`, then `packages/collab/src/doc.ts`, `bind.ts`, `protocol.ts`, `client.ts` and
`services/collab/src/server.ts`.

### 7.1 The document is a CRDT

A CRDT (conflict-free replicated data type) lets replicas apply the same set of updates in any order, any number of
times, and end identical (strong eventual consistency). Yjs provides the types; ArchFlow decides the _shape_. `roots()` in
`doc.ts` lists them: `meta`, `nodes` (a `Y.Map` of nodes, each itself a `Y.Map` of fields), `nodeOrder` (a `Y.Array`),
`edges`, `edgeOrder`, `layout`, `settings`, `editor`.

The shape is the design. Two people editing _different fields of the same node_ never conflict, because each field is its
own map key. Two people editing the _same field_ is last-writer-wins by Yjs's deterministic rule (the higher client id
wins ties); the loser's value is overwritten on every replica identically. Nested objects inside a field are LWW as a whole
(a known limitation, section 13). Order lives in separate arrays so that concurrent inserts interleave instead of
overwriting each other; `materialize()` then reconciles orders with the key sets (it appends keys missing from the array,
sorted, and drops array entries without a node), which makes the result well defined even when the arrays and maps
disagree after concurrent deletes.

Every writer in the application goes through the functions in `doc.ts` (`addNode`, `setNodeField`, `patchNode`,
`removeNode`, `addEdge`, `setLayout`...). Each wraps its change in one `doc.transact(..., origin)`, so a logical edit is one
update and one undo step. The `origin` tag is how the editor tells its own edits from remote ones (`LOCAL` in `bind.ts`).

**Seeding.** A new room is created from the stored head version by `seedUpdate()`, which sets
`d.clientID = SEED_CLIENT_ID` first. Identical seeds then produce _identical structs_, which Yjs integrates once. If the
service crashes before its first flush and re-seeds, the second seed merges with the first instead of duplicating every
node. Remove that line and see which test fails (exercise 7.3): it is a concurrency bug fixed by making an operation
idempotent.

### 7.2 Binding the editor to the CRDT

The editor keeps its own immutable document; `bind.ts` converts in both directions and holds no React state, so the
feedback loop rules are testable without a browser. `applyToYjs(doc, before, after)` diffs and writes only what changed;
`fromYjs(doc)` materializes. A local edit is written with origin `LOCAL`, so the observer knows not to re-render from its own
echo. A subtle rule (section 11): an edit must not write _display-only_ repairs. `separateCoincident` (`placement.ts`)
shows two components stored at identical coordinates in different slots, as a pure function of the converged layout
ordered by id; if that display repair were written back to the shared document it could overwrite a collaborator's
concurrent drag. `applyToYjs` therefore treats a position equal to what the replica already _displays_ as not an edit (the `shown` map in its layout loop).

### 7.3 The wire protocol

`protocol.ts` implements the y-protocols sync handshake: client sends `syncStep1Frame` (its state vector), the peer answers
`step2Frame` (the missing updates), and from then on `updateFrame` carries incremental updates. Awareness (cursors,
presence) is a separate message type with its own, smaller rate limit.

### 7.4 The service

`CollabServer` (`server.ts`) in order of a connection's life:

1. `accept` creates a `Conn` in state `auth` with two token buckets and an auth timeout.
2. `onAuth` expects one JSON frame `{type:"auth", ticket}` and calls `backend.redeem(ticket)`. A ticket is minted by
   `POST /projects/{id}/collab-ticket` (any member, viewer or above), stored hashed, **single-use and short-lived**:
   `routers/internal.py:redeem` does `UPDATE ... WHERE used_at IS NULL AND expires_at > now RETURNING ...` so redeeming is
   an atomic compare-and-set in the database; two connections cannot use one ticket.
3. The connection moves to `joining` while its room loads (`Room.init`: snapshot + updates from the backend, or a
   `seedUpdate` of the head version if the document is empty). Frames arriving meanwhile are queued, bounded to 64 frames
   or 1 MiB.
4. `ready`: `handle()` processes frames. A **viewer** may only send a no-op sync reply (`isNoop`); any update that adds
   structs or deletions is a write attempt and kicks the connection with `forbidden` and an audit row.
5. For an editor, `Room.admit(update)` applies the untrusted update to a **scratch copy** of the document and runs
   `checkStructure`; only if it passes is it applied to the live document (`Y.applyUpdate(room.doc, payload, c)`). A hostile
   update that would create an unexpected root type or exceed `LIMITS` never touches shared state.
6. Persistence: `Room.flush` merges pending updates with `Y.mergeUpdates` and appends them through the backend; after
   enough updates or bytes it compacts a snapshot. A failed append puts the batch back and sets `degraded`, so persistence
   failure degrades durability but not availability.
7. Revocation: the service periodically re-checks each connection (`recheckMs`) with `/internal/v1/collab/check`; if the
   session or membership has gone it closes with `CLOSE.revoked`. The client treats `revoked`, `forbidden` and
   `unauthorized` as `denied` (no reconnect loop) and anything else as retry with jittered exponential back-off
   (`client.ts:retry`).

### Exercises for section 7

**7.1 (run).** Save and run. Observe that the replicas converge, that duplicates are harmless, and that exactly one of the
two concurrent values wins everywhere (which one varies between runs because Yjs client ids are random):

```js
import { scenario } from "@archflow/contracts";
import {
  Y,
  seedUpdate,
  materialize,
  setNodeField,
  addNode,
  canonicalJson,
} from "@archflow/collab";
const model = JSON.parse(JSON.stringify(scenario(0)));
const seed = seedUpdate(2, model, {}, "demo");
const mk = () => {
  const d = new Y.Doc();
  Y.applyUpdate(d, seed);
  return d;
};
const a = mk(),
  b = mk();
const app = model.nodes.find((n) => n.kind === "app").id;
setNodeField(a, app, "slots", 3);
setNodeField(b, app, "slots", 9);
addNode(a, { kind: "cache", id: "cacheA" });
addNode(b, { kind: "cache", id: "cacheB" });
const ua = Y.encodeStateAsUpdate(a),
  ub = Y.encodeStateAsUpdate(b);
Y.applyUpdate(a, ub);
Y.applyUpdate(b, ua);
Y.applyUpdate(a, ub);
console.log(
  canonicalJson(materialize(a).model) === canonicalJson(materialize(b).model),
);
console.log(materialize(a).model.nodes.find((n) => n.id === app).slots);
```

Change it so the two replicas edit _different_ fields of the same node. Predict, then confirm, that both edits survive.

**7.2 (break it on purpose).** The unit test `tests/collab-placement-audit.test.ts` exists because of a real defect.
In `bind.ts:applyToYjs`, delete the line `if (s && s.x === p.x && s.y === p.y && old) continue;`, rebuild
(`npx tsc -p packages/collab`; the compiler will complain that `s` is unused but still emits) and run that test. Observed:
three of its nine tests fail, including "an unrelated edit does not turn the repair into a position write". Read the
failures and explain, in terms of the CRDT, how a harmless looking write loses a collaborator's drag. Restore the line.

**7.3 (idempotent seeding).** Delete the `d.clientID = SEED_CLIENT_ID;` line in `seedUpdate`, rebuild, run
`npx vitest run tests/collab-doc.test.ts`. Observed: "seeding the same version twice yields byte-identical updates that
integrate once" fails. Describe in your own words what state a room would be in after a crash and a second seeding
without the fixed client id, and find the crash-recovery test that guards the same property from the other side.

**7.4 (the flood).** In `services/collab/src/server.ts` find the `kicked` guard in `kick()` and `onMessage()`. Remove it,
rebuild the service (`npx tsc -p services/collab`) and run
`npx vitest run --config vitest.integration.config.ts tests/integration/collab.integration.ts -t flood`. Observed
before the fix: one flood of 80 frames produced 72 identical `collab.rate_limited` audit rows. Explain why frames keep
arriving after `ws.close()` is called, and why the server handled each one as a fresh violation.

---

## 8. Backend

Python 3.12, FastAPI, SQLAlchemy, Alembic migrations, PostgreSQL. Read `config.py`, `security.py`, `deps.py`, then the
routers.

- **Passwords.** `hash_password` is Argon2id; `verify_password` always performs one verification even for an unknown email
  (against a dummy hash), so response time does not reveal which emails exist.
- **Sessions and tickets** are random 32-byte tokens (`new_token`); only their SHA-256 (`token_hash`) is stored. A database
  leak therefore does not leak usable sessions.
- **Authorization** is by dependency: `viewer`, `editor`, `owner` in `deps.py` resolve the caller's role for the project
  in the URL (`Access`). Routes declare the _minimum_ role (`@router.post("/versions") ... Depends(editor)`). An outsider
  gets the same 404 as for a project that does not exist.
- **Immutable versions.** `create_version` validates the document (`validate_model`), takes `SELECT ... FOR UPDATE` on the
  project row to serialize version numbering, stores `content_hash(document)` (SHA-256 of `canonical()` JSON, which rejects
  NaN/Infinity that JSONB cannot hold) and moves the head pointer. There is no update route for a version.
- **Archives.** `create_archive` stores the payload with `trust="client-submitted"` and computes
  `manifest_bound = (payload.manifest == version.document)`: whether the submitted manifest is the very architecture that
  version contains. It never runs the engine.
- **Internal API.** `routers/internal.py` serves the collaboration service only. It is authenticated by
  `ARCHFLOW_INTERNAL_SECRET` and is not exposed through the web proxy (nginx routes only `/api/` and `/collab/`). In
  production `config.assert_safe` refuses placeholder secrets, short secrets, http origins and insecure cookies; the
  shipped `backend/.env.example` contains only `change-me` values and a test asserts it cannot pass that check.
- **Rate limits** (`security.RateLimiter`) are an in-process sliding window: correct for one API process, not a shared
  limit across several. This is documented as a limitation, not hidden.

**Exercise 8.1.** Using the integration helpers in `tests/integration/stack.ts` (`newUser`, `newProject`, `share`, `call`),
write a test that an editor cannot call `GET /projects/{id}/audit` (owner only) and that a viewer cannot
`POST /archives`. Which status codes do you get, and why is "403 for a known project, 404 otherwise" a deliberate choice
or not? Check `deps.py` before answering.

**Exercise 8.2.** Add an Alembic migration that adds a nullable column to `experiment_archives`. Run `alembic upgrade head`
against a scratch database and `downgrade -1`. What would make the downgrade lossy, and why does that argue for adding
columns nullable first?

---

## 9. The web application

`apps/web/src/main.tsx` selects a screen by URL: `/` serial studio (`Studio.tsx`), `?distributed` (`GraphStudio.tsx`),
`?collab` (`collab/Shell.tsx`; `?collab&e2e` is the mode the browser suite uses), `?lab` (`lab/Lab.tsx`). Four ideas matter:

1. **Simulation runs in a Web Worker.** `simulation.worker.ts` and `distributed.worker.ts` wrap the engines and answer a
   small message protocol (`docs/architecture/worker-protocol.md`), running in batches and yielding so the UI thread
   stays responsive. `useRun.ts` is the React side. The engine package has no DOM and no timers, which is what lets the
   same code run in the worker, in Node tests and in the replay verifier.
2. **The editor document is separate from the shared document.** The editor (`editor.ts`, `GraphStudio.tsx`) works on its
   own immutable state; in collaboration `collab/useCollab.ts` connects a `Client` and `bind.ts` translates both ways
   (section 7.2). A simulation started in a collaborative session runs on a **snapshot** of the graph at start time;
   later edits by other people do not change the running experiment (browser suite step 11-13).
3. **A workspace shell and a token system.** `workspace.tsx` is the grid (header, toolbar, explorer, stage, inspector, dock,
   status bar) with resizable, collapsible panels and sizes persisted per workspace. `tokens.css` defines every colour
   for both themes; `tests/design-tokens.test.ts` asserts both themes define the same tokens, no hex colour is hard-coded
   elsewhere, and text reaches WCAG contrast ratios on every surface.
4. **Observability components are shared.** `observe.tsx` and `Dock.tsx` render results for both studios, and missing
   measurements render as a dash and an empty bar, never as zero (`tests/` and `design-system.test.tsx`), because "no data"
   and "zero" are different claims.

A CSS lesson from this codebase (section 11, case 5): xyflow gives its panels the plain classes `left`, `right`, `top`
and `bottom`. The application also has layout classes with those names. Global class names are a shared namespace;
`redesign.css` now contains a guard block and `tests/design-tokens.test.ts` checks it.

**Exercise 9.1 (devtools; needs a browser).** Open the distributed studio, select the zoom control in the element
inspector, and read the matched rules for `.react-flow__controls`. Find which rules come from `studio.css`, `redesign.css`
and xyflow's own stylesheet, and which wins for `width`. Temporarily disable the guard block in `redesign.css` to see the
original defect.

**Exercise 9.2.** Add a small readout to the status bar (for example the number of components). Find where the status bar
is composed in `workspace.tsx`, add it, and then run `npx vitest run apps/web tests/design-tokens.test.ts` and the
type-check. Which tests constrain you, and which constraint would you have missed without them?

---

## 10. Verification

A gate is only worth what it can catch. Know each one's reach.

| Gate               | Command                                                                     | Proves                                                  | Cannot prove                   |
| ------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------ |
| Types and build    | `pnpm typecheck`, `pnpm build`                                              | Interfaces agree; strict mode holds                     | Runtime behaviour              |
| Unit tests         | `pnpm test`                                                                 | Local logic, invariants, regressions                    | Interaction between processes  |
| Integration        | `pnpm test:integration`                                                     | Real sockets, real PostgreSQL, service and API together | A browser, Docker, other OSes  |
| Backend            | `pnpm test:backend`                                                         | API, authorization, migrations                          | The collaboration service      |
| Analytical, tandem | `node scripts/analytical.mjs --check`, `tandem.mjs --check`                 | Engine matches queueing theory within tolerance         | Behaviour outside those models |
| Replay audit       | `node scripts/replay-audit.mjs --check`                                     | Normalized results are reproducible                     | Other CPU architectures        |
| Mutation harnesses | `scripts/mutations.mjs`, `chaos-mutations.mjs`, `distributed-mutations.mjs` | The tests _notice_ deliberate engine bugs               | That tests are complete        |
| Browser suite      | `pnpm test:browser` (Windows, Chrome)                                       | Multi-user workflows in a real browser                  | Other browsers, scale          |
| Visual baselines   | `pnpm test:visual` (Windows, Chrome)                                        | Layout and theme drift at 3 sizes and 125% scale        | Other browsers and OSes        |
| Persistence        | `pnpm test:persistence` (Docker)                                            | Data survives a stack restart; same DB volume           | Backup/restore, upgrades       |
| Prettier           | `prettier --check .`                                                        | Formatting                                              | Anything semantic              |

**Mutation testing, explained.** `scripts/mutations.mjs` applies one small deliberate bug at a time in the Vite
transform (the source on disk is never changed; `scripts/mutation.config.mjs` rewrites the module text in memory),
runs the relevant tests and requires them to fail. A surviving mutant means a bug of that shape would go unnoticed.
It measures the quality of the tests, which line coverage cannot: coverage tells you a line ran, mutation tells you its
result was checked.

**Contract tests between layers.** `tests/browser-contract.test.ts` statically checks the browser suite against the
application source: every test id the suite uses exists, a prefix selector like `[data-testid^="archive-"]` may not also
match a fixed id such as `archive-result`, and every button or label name the suite clicks exists in the UI. It exists
because the browser suite is expensive to run (it needs your Windows machine) and its failures were selector mistakes.

**Exercise 10.1.** Add a mutant to `scripts/mutations.mjs` for `ratio(v.queued, v.admissions)` →
`ratio(v.queued, v.arrivals)` is already there; add another of your own choosing, for example in `Station.enqueue`. Does an
existing test kill it? If not, write the test that does, and note that the test you wrote is a statement about
behaviour that was previously unspecified.

**Exercise 10.2.** The repository's rule is that a failing check is never "fixed" by loosening it. Take the failing-case of
exercise 3.1 and write the one-paragraph explanation of why changing the test tolerance instead of the engine would have
been wrong.

---

## 11. Case studies

Each of these is a real defect found in this project. They are the best illustration of how the principles above get tested.

**1. Components on top of each other (placement).** Two editors each added a component; both computed the same default
position from the same state; the components coincided and one swallowed pointer events. Two fixes, in `placement.ts`:
`placeNew` is collision-aware at creation, and `separateCoincident` is a pure function of converged state so that every
replica _displays_ coincident components apart. A follow-up audit found that the display repair was being written back to
the shared document, which could overwrite a concurrent drag (`bind.ts:applyToYjs`). Lesson: in a CRDT, a write that looks
like a no-op is not, and a display transformation must never become shared state.

**2. "Step is disabled" was correct.** The browser suite added unconnected components and then expected to simulate. The
validator (`parseGraph`) rejects an unreachable component, so Run and Step were _rightly_ disabled. The product was
right and the test was wrong. Lesson: before changing code, find out which side of the contract is violated, using the
real validator (`tests/graph-runnable.test.ts` does).

**3. A selector that matched the wrong element.** `[data-testid^="archive-"]` matched the toolbar button
`archive-result` before any archive row. The disclosure text the test was checking existed all along. Lesson: when an
assertion's _actual_ value is another element's text, suspect the locator first. The fix scoped the locator to the
dialog and to `tr`; `tests/browser-contract.test.ts` now makes this class of mistake a unit-test failure.

**4. One flood, seventy-two audit rows.** `CollabServer.kick()` called `ws.close()`, but closing takes a round trip and
frames already on the wire keep arriving; each failed the rate-limit check and kicked again, writing a fresh audit row and
backend call. Beyond being wasteful, it let one misbehaving client create unbounded audit rows and a burst of backend
load. Fix: a `kicked` flag; a kicked connection's frames are ignored. The regression test counts exactly one row.
Lesson: operations that start a close are not instantaneous; state machines need a "closing" state.

**5. The zoom control as wide as the sidebar.** Global CSS classes `left`, `right`, `top` collided with the same words
that xyflow adds to its panels. Lesson: the cascade is shared mutable state. Prefer component-scoped class names, and
where you cannot, write a guard and a test.

**6. A mutation harness that sometimes reported nothing.** The serial harness ran vitest with `--bail=1` over several test
files in parallel. About two runs in ten, vitest exited 1 (the mutant was killed) but the JSON report held no failing
test, because stopping early raced the reporter. The harness's assertion then failed on a _detected_ mutant. Without
`--bail`, 15 of 15 runs were identical. Lesson: a flaky check is a measurement problem until proven otherwise; find the
mechanism by reproducing it with a loop, not by retrying.

---

## 12. Design decisions and tradeoffs

| Decision                                                            | Why                                                                            | What it costs                                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Deterministic engine, per-node random streams                       | Reproducible results; attribution of changes; archives can be replayed         | 32-bit streams; any engine change can change every stored fingerprint                        |
| Strict schemas plus separate graph validation                       | One place defines validity; hostile input stopped early                        | Every new field touches schema, UI, docs and evidence                                        |
| Closures as events in the graph engine                              | Readable request stories; few event kinds                                      | Heap contents cannot be serialized or inspected                                              |
| CRDT (Yjs) with a fine-grained map per node                         | Concurrent edits to different fields never conflict; offline editing merges    | Same-field edits are last-writer-wins; nested values are atomic; document size limits needed |
| Server stores archives as `client-submitted`, replay in the browser | The server never runs untrusted manifests                                      | No server attestation; verdicts are per-viewer                                               |
| Ticket-based WebSocket auth, single use, re-check on a timer        | Cookies are not sent reliably cross-origin; revocation must reach live sockets | Revocation latency up to `recheckMs`                                                         |
| Validate updates on a scratch document                              | Hostile updates never reach shared state                                       | Memory and CPU per update; bounded by `LIMITS`                                               |
| Process-local rate limits                                           | Simple, no extra infrastructure                                                | Not shared across instances (limit of one service and one API process)                       |
| No server-side simulation                                           | Safety and simplicity                                                          | Heavy experiments run in the user's browser                                                  |
| Mutation harnesses and analytical checks in the repo                | The tests are themselves tested; the engine is anchored to theory              | Slower verification; harness maintenance                                                     |

Read the ADRs (`docs/adr/001`–`007`) for the original reasoning. When a decision here seems wrong to you, the useful
question is which row's _cost_ you would rather pay, and what test would show the benefit holds.

---

## 13. Known limitations

State them plainly; none is a secret and each is a future-work item (`docs/roadmap-next-stages.md`).

- **The simulator has not been validated against a real system.** Its internal consistency is tested; its resemblance to
  production is not yet measured (Phase 8).
- Engine scope: abstract network delivery, aggregate draining in some pools, one scaling pool, short statistical runs,
  first-seed evidence in some audits (`docs/audits/`).
- 32-bit random streams; stream collisions are detected, not made impossible.
- Collaboration: distributed documents only; nested fields last-writer-wins; one collaboration service instance (rate
  limits, presence and room ownership are process-local).
- Archives are never verified by the server.
- The test evidence is one Chrome on Windows (browser) and one Linux machine (everything else); no CI, no other browsers.
- Performance numbers are single-host loopback.
- Security review was internal; no external review, TLS termination or backup and restore drill yet (Phase 13).
- Some tests are timing-bound (the integration suite waits up to a few seconds for events). One such test failed once and
  could not be reproduced afterwards; see `docs/collab/phase-6-report.md` section 22.3 and the stabilization notes.

---

## 14. Capstone exercises

Do these when you can explain sections 1 to 8 without looking.

**A. Find the bug (diagnosis).** Introduce, in a scratch branch, a bug in `Station.dequeue` that returns the _last_ element
instead of the first. Before running anything, list which of the following would notice, and in what order: the
conservation invariant, a unit test, the analytical check, the mutation harness, the replay audit. Then run each and
compare with your prediction. (Observed with `fifo.pop()` in place of `fifo[head++]` in `Station.dequeue`: the 48 analytical checks still report 0
failures, because service order does not change the _mean_ wait in M/M/c, and the core engine test files still pass.
The full unit suite does notice: exactly one test fails, "1200 serial scenarios match independent list calendar,
visits and offline metrics", because it compares the engine with an independently written reference that observes
order. Read that test and explain why an independent re-implementation catches what a statistical check cannot.)

**B. Add a component kind (extension).** Design a `ratelimit` that rejects with probability `p` (a probabilistic shedder).
List every file you must touch: schema (`contracts/src/distributed.ts`), the engine branch in `Distributed.call`, a stream
role if you draw random numbers, the library in the UI (`infra.tsx` categories), docs, the mutation list, and a fingerprint
policy for archives made before the change. Implement only the engine and schema parts and write the unit test first.

**C. Make the collaboration service observable.** `CollabServer` already keeps `stats` and a `log` method. Add a counter
for frames ignored after a kick. Write the integration test that fails without it, using the flood scenario in
`tests/integration/collab.integration.ts`.

**D. Reproduce a flaky test scientifically.** Pick any integration test, run it 30 times in a loop under artificial CPU
load (`yes > /dev/null &` per core), record pass counts, and report the rate with the number of trials. If it never fails,
say "not reproduced in N runs", not "fixed".

**E. Explain a number.** Take `scenario(0)` (observed 1248 successes, 734 rejections of 2000). Without running more
experiments, derive the approximate service rate of `api` from the arrival rate, slots, service time and queue size, using
only the schema fields. Then check your derivation against the engine by changing one parameter and predicting the new
rejection count.

**F. Write the next paragraph of this guide.** Pick a module that this guide skips (`infrastructure.ts`, `lab/diff.ts`,
`routers/workspaces.py`), read it until you can predict every test in its test file, and write the section in the same
form: purpose, mechanism with file and function names, a mathematical or protocol idea if there is one, a runnable
exercise. Submit it as a documentation change.
