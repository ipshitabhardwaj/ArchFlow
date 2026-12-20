# Windows setup, browser suite and Docker verification

## Isolated Python environment (do not use global Python)

The `sse-starlette 3.4.4 requires starlette>=0.49.1` conflict comes from packages already installed in the _global_
Python. ArchFlow does not depend on `sse-starlette`; its backend pins `starlette 0.46.2`. Do not upgrade the pin and do
not modify global packages. Use a dedicated virtual environment instead (CMD, from the repository root):

```
py -3.10 -m venv .venv-backend
.venv-backend\Scripts\python.exe -m pip install --upgrade pip
.venv-backend\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
.venv-backend\Scripts\python.exe -m pip check
set ARCHFLOW_PYTHON=%CD%\.venv-backend\Scripts\python.exe
```

`pip check` must print `No broken requirements found` inside the venv. `.venv-backend` is git-ignored.

## Browser suite (real Chrome, real services)

```
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm build
set ARCHFLOW_PYTHON=%CD%\.venv-backend\Scripts\python.exe
corepack.cmd pnpm test:browser
```

Evidence: `docs\collab\browser\log.json` (per-step status, verdict) and screenshots in the same folder. The suite starts its
own throw-away PostgreSQL, API, collab service and web server; it does not touch the Compose stack or its volume.

## Docker Compose (existing stack, existing volume)

Do **not** run `docker compose down -v`, do not delete `.env`, do not regenerate secrets. Restart and persistence check:

```
docker compose ps
docker compose restart collab
docker compose restart api
docker compose ps
docker compose stop
docker compose up --wait
```

`stop` followed by `up` keeps the `pgdata` volume. Then open http://127.0.0.1:8080, sign in with an account created before the
restart and confirm the project, versions and archives are still present. Only `docker compose down -v` deletes data.
Smoke script: `node scripts\compose-smoke.mjs` (checks `/api/readyz`, `/collab/healthz`, and that `/api/internal/` is 404).
