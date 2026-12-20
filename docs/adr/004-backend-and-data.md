# ADR 004 · Backend service boundaries and PostgreSQL data model

Status: accepted for Phase 6.

## Decision

Three deployable parts, one trust boundary each.

| Part                        | Technology                         | Owns                                                                                             |
| --------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| Web app                     | existing React, Vite, Workers      | local-first editing and every simulation                                                         |
| API (`backend/`)            | FastAPI, SQLAlchemy 2, Alembic, PG | accounts, sessions, workspaces, projects, membership, versions, archives, audit, Yjs persistence |
| Collab (`services/collab/`) | TypeScript, `ws`, Yjs              | live document rooms, awareness relay, structural and quota checks of untrusted updates           |

Only the API touches PostgreSQL. The collab service holds no database credentials. It authorizes and persists through an internal API protected by a service secret (constant-time compared, never sent by browsers). Simulation never runs on a server in Phase 6: Workers consume an immutable snapshot, so the validated engines are unchanged.

Deviation from the preferred stack: the collaboration service is TypeScript instead of Python. Reason: Yjs and `@archflow/contracts` (the only complete validator of executable manifests) are TypeScript. A Python collaboration server would need a second implementation of both.

## Data model (migration `0001`)

`users`, `sessions`, `workspaces`, `workspace_members`, `projects`, `project_members`, `project_versions`, `experiment_archives`, `collab_ticket`, `ydoc_snapshots`, `ydoc_updates`, `audit_events`.

- Primary keys are UUIDs. Every project, version and archive row carries `workspace_id`; every query filters by it as well as by id, so a forged identifier from another workspace matches no row.
- `project_versions` rows are append-only. `experiment_archives` rows are append-only. PostgreSQL triggers reject `UPDATE` and `DELETE` on both, so immutability does not rely on application code. A project delete is a soft flag on `projects`.
- Versions store the canonical JSON document, its SHA-256 over canonical serialization, kind (`serial-v1` or `distributed-v2`) and a monotonically increasing per-project `number`.
- Hash identifies content, not authenticity, matching the existing fingerprint rule.

## Quotas

Per user: 10 workspaces. Per workspace: 50 projects. Per project: 500 versions, 200 archives. Version document ≤ 256 KiB (`MAX_BYTES`). Archive payload ≤ 8 MiB. Collab update ≤ 256 KiB, collab document ≤ 2 MiB. Violations return 413 or 409 and are audited.

## Consequences

Local-only usage needs none of this. The API contract is versioned under `/v1`; migrations are forward Alembic revisions with a tested upgrade from an empty database.
