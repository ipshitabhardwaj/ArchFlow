# Architecture

```
browser (React studio + Yjs replica in IndexedDB)
   | HTTPS  /api/*        -> FastAPI (auth, projects, versions, archives, tickets)  -> PostgreSQL
   | WSS    /collab/*     -> collab service (TypeScript, ws + Yjs)  -> internal API (X-Internal-Secret) -> PostgreSQL
```

- Only the API touches the database. The collab service reads and persists through `/api/internal`, which is never
  exposed on the public origin (nginx and the Vite proxy return 404 for it; covered by `proxy.integration.ts`).
- Deviation from the original plan (ADR 006/007): the collab service is TypeScript because it must run the same Yjs and
  validation code as the client.
- Rooms are seeded from the head version, deterministically (`seedUpdate`, client id 1), so a crashed room re-seeds
  to identical state. Updates are admitted on a scratch clone (O(document size) per update) and persisted by debounce.

## Shared document

Yjs types: `meta`, `nodes` (Y.Map of Y.Map, field-granular), `nodeOrder`, `edges` (key `from>to:port`), `edgeOrder`,
`layout`, `settings`, `editor`. Observations and results are never stored in the CRDT.

## Editor binding (`packages/collab/src/bind.ts`)

`fromYjs` projects the CRDT to the editor `Doc`; `applyToYjs` diffs a new `Doc` against Yjs at field level in one
transaction with origin `LOCAL`; `createUndo` is a `Y.UndoManager` tracking only `LOCAL`, so undo never reverts a
collaborator. Component ids are stable. A no-op diff writes nothing, so there is no React/Yjs feedback loop.

## Simulation isolation

A run takes an immutable snapshot that passed the authoritative parser (`distributedSchema`/`parseGraph`). A shared draft
that fails the parser keeps the last good state, makes the editor read-only and shows an alert; it can never be run.
Remote or local edits during a run only mark the result **stale** (manifest identity is kept). Measured: identical
results under an edit flood (docs/collab/performance.md).

## Supported scope

Collaborative: distributed (`kind 2`) documents. Not collaborative: serial v1 studio, and the chaos plan (not in the
shared document). Presets and file import are disabled in collaborative mode. No parity is implied.
