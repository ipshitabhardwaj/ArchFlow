# 001 • Single source for contracts — accepted

Keep schemas, validators and event types in one private pnpm package until separate consumers justify splitting them. Multiple packages now would create version coupling without independent deployment. Use Zod 4 strict objects for runtime validation, inferred TypeScript and exported draft 2020-12 schemas. Hand-maintained parallel interfaces would drift. Graph constraints still require code. Schema regeneration and parity fixtures guard the boundary.

Use Node 22.20 with native ESM and NodeNext resolution to test the compiled package without bundler aliases. Pin pnpm 10 for workspace and lockfile repeatability, TypeScript 5.9 for strict builds, Vitest 4 for tests and Prettier 3 for deterministic formatting. No frontend or server toolchains yet.
