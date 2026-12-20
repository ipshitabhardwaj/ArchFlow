# ADR 007 · Immutable snapshots, experiment archives and migration of local projects

Status: accepted for Phase 6.

## Revision model

The live document is a mutable draft. A **version** is created only explicitly (editor or owner), from a materialized document that passed the contract parser. Versions are immutable and numbered per project; the project's `head_version_id` points to the latest.

Rules:

- A simulation starts from the frozen result of parsing one document. Later edits cannot reach it: the Worker receives a structured clone.
- A result keeps its manifest identity (`version_id`, content hash and engine version) in its archive.
- An archive is `current` when its version is the project head, otherwise `superseded`. This is computed at read time; no row is mutated.
- The editor shows `Draft differs from v{n}` by comparing the hash of the materialized draft with the head hash.
- Only summary results and bounded evidence are archived (limit 8 MiB). High-frequency observations stay in the browser and are never written to the CRDT.

Serial, distributed and chaos semantics are untouched: the document kinds map to `serial-v1` and `distributed-v2`, and the optional chaos plan stays inside the validated snapshot as before.

## Validation placement

The generated JSON Schemas (`schemas/`) are the structural check in Python: shape, types, bounds and size. They cannot express graph rules (reachability, port counts, cycles), so the API **does** store a structurally valid but semantically invalid version, as a version control system stores a broken commit. This is a known limitation, not a safety hole: the semantic gate is `@archflow/contracts` (`parseGraph`, `parseManifest`), which every run passes through in the browser before a Worker starts and again inside the engine constructor. Nothing unparseable can execute. A follow-up could expose the TypeScript validator to the API through a sidecar, at the cost of a second service dependency.

## Migration from local projects

Local IndexedDB projects are not changed or removed. "Share this project" posts the existing validated document as version 1 of a new server project and creates the CRDT document from it. Afterwards the local copy is a clone, labelled with the server project id. No automatic background upload.
