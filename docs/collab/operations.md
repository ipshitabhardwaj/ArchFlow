# Operations

**Local dev**: `pip install -r backend/requirements-dev.txt`, set env as in `.env.example`, `alembic upgrade head`,
run uvicorn, `pnpm --filter @archflow/collab-service start (after pnpm build)`, `pnpm --filter @archflow/web dev` (proxies `/api` and `/collab`).

**Compose**: `cp .env.example .env`, fill every blank secret (compose refuses to start otherwise), then
`docker compose up --wait`. Services db, migrate, api, collab, web; ports bound to 127.0.0.1; volume `pgdata`; health
checks on each. **Compose was written but NOT executed here (no Docker). Treat it as unverified.**
Troubleshooting: `migrate` failing -> check `DATABASE_URL`; `collab` exits at start -> read the config problem list;
401 on WS -> clock/ticket expiry; 404 on `/api/internal` is intended.

**Verification entry point**: `pnpm verify` (`--list`, `--only <stage>`, `--group fast|slow|services|browser|docker`).
Exit 0 pass, 1 fail, 3 blocked; blocked stages are reported and never silently skipped. Results: `docs/verification/last-run.json`.

**Browser suite**: see windows.md for the isolated Python venv and exact Windows CMD commands.
`pip install -r backend\requirements-dev.txt; pnpm install; pnpm build; $env:ARCHFLOW_PYTHON="python"; pnpm test:browser`.
