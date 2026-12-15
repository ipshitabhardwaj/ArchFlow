# Working on ArchFlow

Read PROGRESS.md and IMPLEMENTATION_PLAN.md first. Inspect the affected packages, identify dependencies and risks, and agree on measurable exit criteria before each milestone. Stop at the requested review boundary.

- Use Node 22.20 and pnpm 10.28.2. Run pnpm check from the root. Keep the lockfile and generated schemas in sync.
- Contracts are independent of the engine. Neither may import UI, server, storage or AI code. Treat imports as untrusted and validate before execution.
- Preserve reproducibility. Keep virtual time, random streams and tie ordering explicit. Change version identifiers when semantics change. No fabricated observations or silent model approximations.
- Add failing regression cases for bugs. Record assumptions and material trade-offs in docs. Never weaken tests to pass a gate.
- Keep secrets and local artifacts out of version control. Preserve unrelated edits.
- At each boundary update PROGRESS.md with scope, paths, commands, results, benchmarks if run, limitations, open issues and next steps.
