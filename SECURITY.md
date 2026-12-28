# Security policy

## Supported versions

ArchFlow is pre-1.0 and under active development. Security fixes are made on the `main` branch only.

## Reporting a vulnerability

Please do **not** open a public issue for a security problem. Report it privately through the repository's **Security** tab,
then **Report a vulnerability** (GitHub private vulnerability reporting). If that option is not visible to you, contact the
maintainer through the profile listed on the repository. Include:

- a description of the issue and its impact,
- steps or a proof of concept to reproduce it,
- the affected component and version or commit.

You can expect an acknowledgement and an assessment; ArchFlow is maintained by one person, so please allow reasonable time.

## Scope and known limits

The collaboration stack's threat model, review findings and **residual risks** are documented in
[docs/collab/security.md](docs/collab/security.md). In particular, the Docker Compose setup is for local development and
verification: it has no TLS termination, backup and restore drill, or external security review, and must not be exposed to the
internet as is. Simulation results are produced by the client and are recorded in archives with explicit provenance; see
[the archive trust model](docs/collab/archive-trust-model.md).

Never commit `.env` or any credential. If you find a secret in the repository history, report it as above.
