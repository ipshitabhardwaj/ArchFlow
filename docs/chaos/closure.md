# Phase 5 closure notes (2026-12-20)

## Independent reproduction on Linux

Environment: Linux x64 VM (4 cores), Node 22.24.0, pnpm 10.28.2 installed through npm because Corepack could not reach the registry, frozen lockfile, repository copied without `node_modules`, `.git` or `coverage`. Each step below is the exact command inside `pnpm check`, run in the foreground as its own invocation because a single tool call is capped at 180 s. No single chained `pnpm check` exit status was recorded here.

| Step                                     | Exit | Result                       |
| ---------------------------------------- | ---- | ---------------------------- |
| `pnpm install --frozen-lockfile`         | 0    | lockfile current             |
| `pnpm build`                             | 0    | contracts, engine, web build |
| `pnpm typecheck`                         | 0    |                              |
| `node scripts/schemas.mjs --check`       | 0    | 4 schemas                    |
| `pnpm test`                              | 0    | 24 files, 188 tests passed   |
| `node scripts/demo.mjs --check`          | 0    |                              |
| `node scripts/analytical.mjs --check`    | 0    | 48 checks, 0 failures        |
| `node scripts/tandem.mjs --check`        | 0    | 44 checks                    |
| `node scripts/replay-audit.mjs --check`  | 0    | 66 normalized matches        |
| `prettier --check .`                     | 0    |                              |
| `node scripts/chaos-mutations.mjs`       | 0    | 8 of 8 detected              |
| `node scripts/distributed-mutations.mjs` | 0    | 6 of 6 detected              |
| `node scripts/mutations.mjs`             | 0    | detected                     |
| `node scripts/chaos.mjs`                 | 0    | suite figures match report   |

Not reproduced here (pending, not passed): Chrome workflows (`chaos-browser`, `studio`, `distributed-browser`, `experiment-browser`), large benchmarks and timings, V8 scoped coverage, screenshots. These remain historical Windows/Chrome results.

## Mutation-harness assertion failure

Phase 5 recorded one unexplained assertion stop when a legacy mutation harness ran concurrently with another run. Mutants are applied only inside the child Vitest transform, so on-disk interference is excluded. The remaining candidates are a spawn timeout, a child crash or malformed child output, each of which the old bare assertions reported without detail.

Reproduction attempt: three different harnesses concurrently, then six concurrent copies of the chaos harness, on 4 cores. All exited 0. Each harness takes about 6 s alone, so the 90 and 120 s timeouts are unlikely to be reached by contention alone. The original failure was not reproduced and its cause remains unestablished, possibly Windows-specific.

Mitigation: `scripts/mutant-diagnostics.mjs` now makes the chaos and distributed harnesses fail with the exit status, signal, spawn error, whether the mutation applied, and stdout and stderr excerpts. This distinguishes an environmental failure from an undetected mutant. Detection logic and assertions were not weakened.
