# Contributing to ArchFlow

Thanks for taking an interest. ArchFlow is a rigorous project: the simulator's value depends on determinism and on honest claims,
so the contribution rules below favour evidence over speed.

## Set up

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm check
```

On Windows use `corepack.cmd`. The setup options (studio only, Docker, headless) are in the [README](README.md#quick-start).

## Before you open a pull request

1. Run `corepack pnpm check`. It must pass: build, strict typecheck, schema drift, unit tests, demos, analytical suite and
   Prettier. Run `corepack pnpm schemas` after an intentional contract change and include the regenerated files.
2. If you touched the backend, run `corepack pnpm test:backend`. If you touched collaboration, run
   `corepack pnpm test:integration`.
3. Add or update tests for the behaviour you changed. Do not weaken or delete an existing assertion to make a change pass; if an
   assertion is wrong, explain why in the pull request.
4. Keep commits focused, with a message that says what changed and why.

## Rules the project holds itself to

- **Determinism.** The same design and seed must give the same result. Do not introduce wall-clock time, unseeded randomness
  or iteration-order dependence in the engine.
- **No unmeasured claims.** Do not state that something is fast, correct or validated unless a committed test, benchmark or
  measurement shows it. Say what was run and where.
- **Evidence is immutable.** Files under `validation/results/` are measurement records. Never edit or reformat them.
- **Negative results are published.** If a comparison fails, record it; do not retune the model to hide it.
- **No secrets in git.** Use `.env` (git-ignored). `.env.example` holds placeholders only.

## Reporting bugs

Open an issue with the steps to reproduce, the seed and manifest if a simulation is involved, your Node version and operating
system, and the expected and actual result.

## Licensing

By contributing you agree that your contribution is licensed under the project's [MIT License](LICENSE).
