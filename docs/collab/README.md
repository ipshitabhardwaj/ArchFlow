# ArchFlow collaboration (Phase 6)

Shared projects, real-time editing, version history and experiment archives for the **distributed** studio.

| Document                                                   | Contents                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| [architecture.md](architecture.md)                         | Services, data flow, Yjs document, binding, simulation isolation, scope  |
| [auth-and-authorization.md](auth-and-authorization.md)     | Sessions, CSRF, roles, tickets, live revocation                          |
| [conflict-semantics.md](conflict-semantics.md)             | What happens when two people edit the same thing                         |
| [archive-trust-model.md](archive-trust-model.md)           | Structural vs semantic validity, identity, verified execution            |
| [migration-and-user-guide.md](migration-and-user-guide.md) | Local to collaborative migration and everyday use                        |
| [security.md](security.md)                                 | Threat model, review findings, residual risks                            |
| [operations.md](operations.md)                             | Backend setup, Docker/Compose, troubleshooting, verification entry point |
| [performance.md](performance.md)                           | Measured numbers, workloads, limits                                      |
| [phase-6-report.md](phase-6-report.md)                     | Engineering report, acceptance matrix, blockers                          |

Local-only mode is unchanged: open the studio normally and nothing is uploaded. Collaboration lives at `/?collab`.
