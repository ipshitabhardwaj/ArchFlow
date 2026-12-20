# Docker persistence verification

Status: **executed on Windows against the Compose stack and passed 29/29** (2026-12-20, user-reported: 10 pre-restart and
19 post-restart checks; the original `archflow_pgdata` volume was preserved; sessions, permissions, immutable versions,
archives, the collaborative document and deterministic replay survived `docker compose stop` and `up --wait`). The readiness
polling was exercised for real (attempt 1 ECONNRESET, attempt 2 HTTP 200, ready after 530 ms). Earlier runs here (Linux,
no Docker) covered the API, collaboration service and web proxy only. Not covered: Docker on other hosts, backup/restore,
upgrade with a schema migration, more than one collaboration instance.

## What it does

`scripts/compose-persistence.mjs` (npm script `test:persistence`):

1. **Seed** (adds data; nothing is deleted or overwritten): registers three throwaway users (owner, editor, viewer) with
   cookie sessions and the CSRF header, owner creates a project in their workspace and shares it, saves an initial
   version, then the owner and the editor connect through the web origin (`/collab/ws`) and edit **different fields
   concurrently** (the editor also moves a component). Both replicas must converge. The owner then saves an immutable
   version from the collaborative document and archives an experiment produced by a real engine run (manifest, result and
   fingerprint). A viewer's write is refused. Everything needed to compare later is written to `.persistence-state.json`
   (git-ignored; it holds the throwaway users' random password).
2. **Restart**: `docker compose stop` (graceful, volumes untouched) then `docker compose up -d --wait`. No `--build`, no
   `-v`, no `down`, no environment overrides: Compose reads your own `.env`, so secrets are never regenerated.
3. **Verify** (read-only, repeatable): the pre-restart session cookies still work and fresh logins work; workspace,
   project, members and roles are unchanged; the viewer is still refused and can still read; the version has the same
   number, content hash and canonical document; the archive exists with the same hash, still matches its stored fingerprint,
   and **re-executing its manifest reproduces the fingerprint**; owner, editor and viewer each connect fresh and the
   collaborative document (model and layout) is identical to the pre-restart one; the `archflow_pgdata` volume has the same
   creation time (it was not recreated).

Exit code 0 = all checks passed, 1 = a check failed, 2 = could not run.

## Windows CMD

```
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm build
docker compose up --build --wait
corepack.cmd pnpm test:persistence
```

To repeat only the checks later (for example after rebooting Docker Desktop or the machine):

```
node scripts\compose-persistence.mjs verify
```

A harder check, a crash instead of a graceful stop, is deliberately not automated here; run `docker compose kill` then
`docker compose up -d --wait` and then `verify` if you want it. Edits made in the last flush interval before a kill may
legitimately be lost; the browser suite and `docs/collab/conflict-semantics.md` describe the recovery contract.

## Not covered

Backups, upgrades across schema versions, and a multi-instance deployment. The test users and project stay in the database
(named `persist ...` and `persistence-check ...`); remove them through the application if you do not want them.
