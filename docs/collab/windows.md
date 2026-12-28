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

## Visual baselines (no backend needed)

`pnpm test:visual` captures the distributed studio (idle, and after a run) at 1440x900, 1024x768, 800x600 and 1280x720 at 125% display
scale, in both themes, and compares each capture with `docs/visual-baselines/`. The first run, or a run after an intended visual
change, writes the baselines. Review the images before committing them:

```
corepack.cmd pnpm build
corepack.cmd pnpm test:visual -- --update
corepack.cmd pnpm test:visual
```

A capture fails when more than 0.2% of its pixels differ by more than 24 on any colour channel, or its size changed. The diff image
goes to `scratch\visual-diff\`. Baselines are only comparable on the same kind of machine (font rendering differs between systems).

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

## Demo GIF

`docs/assets/demo.gif` is recorded from the production build by `scripts/demo-gif.mjs`: the distributed studio in the dark theme, idle, a run,
then the Stations and Trace tabs of the results dock. It needs Chrome and no backend.

```
corepack pnpm install
corepack pnpm build
corepack pnpm demo:gif
```

The encoder is covered by `tests/demo-gif.test.ts`; the browser part runs only on a machine with Chrome. Open the GIF before committing it
and check that every frame is complete and the file is under 9 MB (the script refuses a larger one).
