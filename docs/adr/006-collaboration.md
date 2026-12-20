# ADR 006 · Yjs document, synchronization protocol, persistence and conflicts

Status: accepted for Phase 6.

## Document structure

One `Y.Doc` per project, schema tag `archflow-collab/1`.

| Shared type                   | Key                       | Value                                                                   |
| ----------------------------- | ------------------------- | ----------------------------------------------------------------------- |
| `Y.Map` `meta`                | `schema`, `kind`, `name`  | scalars; `kind` is 1 (serial) or 2 (distributed)                         |
| `Y.Map` `nodes`               | node id                   | `Y.Map` of that node's top-level configuration fields                   |
| `Y.Map` `edges`               | `from>to:port`            | `Y.Map` of the edge's fields                                            |
| `Y.Map` `layout`              | node id                   | `Y.Map` with `x`, `y`, `name`                                           |
| `Y.Map` `settings`            | `workload`, `retry`, …    | one JSON value per top-level model section                              |

The model is never stored as one replaced blob. Node fields merge per field, so two editors changing different fields of one node both win. Nested values (a service distribution, a segment list) are atomic per field: concurrent edits of the same field resolve by Yjs's deterministic last-writer rule, identical on every replica.

## Defined conflict behaviour

1. **Same field, concurrent**: deterministic winner (Yjs client-id ordering); all replicas converge.
2. **Node deleted while another client edits its field**: deletion wins; the edit is discarded with the node.
3. **Node deleted while another client creates an edge to it**: the edge entry survives in the CRDT but is excluded when materializing. Convergence is unaffected; a later re-creation of the node revives the edge. Deleting a node also deletes its edges locally, so no orphan appears after a single-client delete.
4. **Same edge key created twice**: one edge (the key is the identity). Differing fields resolve as in 1.
5. **Same node id created twice concurrently**: one node entry wins as a whole map; the loser's fields are not merged into it.
6. **Drafts may be invalid.** Execution always calls `materialize` then the contract parser (`parseManifest` or `parseGraph`) and runs only on the frozen result.

## Durable state versus awareness

Document state is the `Y.Doc` only. Cursors, selection and display colour use the Yjs awareness protocol: in memory, relayed, never persisted, expired by timeout. Simulation observations never enter the document.

## Wire protocol

Binary WebSocket frames using `y-protocols` sync (step 1, step 2, update) and awareness, prefixed by one message-type byte (`0` sync, `1` awareness) and preceded by a JSON `auth` text frame. Limits: frame ≤ 256 KiB, document ≤ 2 MiB, awareness state ≤ 2 KiB, per-connection rate limit (default 60 document updates per second, burst 120). Violations close the socket with a distinct code and are audited. Malformed frames close the connection and never reach the room document.

Every client update is checked on a scratch copy before it reaches the room: it must decode, apply, keep the root shape (only the five roots, only expected value types), stay within node, edge and size ceilings, and not touch the document unless the role permits writes. Rejected updates are not applied or broadcast.

## Persistence and recovery

The collab service debounces (default 500 ms) and appends merged updates to `ydoc_updates` through the internal API, compacting into `ydoc_snapshots` after 200 updates or 512 KiB. Loading is snapshot plus following updates, applied in sequence order. Duplicate and reordered updates are safe because Yjs updates are idempotent and commutative. A graceful shutdown flushes pending state; a crash loses at most one debounce interval of acknowledged edits, and clients still holding those edits resend them on reconnect through sync step 1/2.

## Offline

Clients keep a local `Y.Doc` and persist it in IndexedDB. Edits made offline are ordinary Yjs updates and merge on reconnection with the same conflict rules. A project opened without any server remains an ordinary local project.
