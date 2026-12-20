# Conflict semantics

| Situation                                   | Result                                                          |
| ------------------------------------------- | --------------------------------------------------------------- |
| Two users edit different fields of one node | Both kept (field-granular)                                      |
| Same scalar field, concurrent               | Last writer by Yjs ordering wins, deterministic on all replicas |
| Nested objects (e.g. `service`)             | Last-write-wins as a whole                                      |
| Delete vs concurrent field edit             | Delete wins                                                     |
| Edge to a node deleted concurrently         | Edge omitted when materialized                                  |
| Same edge key created twice                 | One edge                                                        |
| Concurrent add of different nodes           | Both kept                                                       |
| Offline edits                               | Merge on reconnect; downgraded users lose them                  |
| Undo/redo                                   | Only your own transactions; seed is not undoable                |

A half-typed field draft can be overwritten by a remote change to the same field.
Tests: `collab-doc.test.ts`, `collab-bind.test.ts`, `editor.integration.ts`.
