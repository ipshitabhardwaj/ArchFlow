# Phase 8 reference system

A small real stack that ArchFlow's predictions are compared with. The experiments, metrics, tolerances and the
train/holdout split are fixed in `docs/validation/phase-8-preregistration.md`, which was committed before any measurement.

| Piece                                                                    | File                  | ArchFlow counterpart                                                             |
| ------------------------------------------------------------------------ | --------------------- | -------------------------------------------------------------------------------- |
| Load generator (open loop, latency from the intended send time)          | `loadgen.mjs`         | `source` node: `poisson` or `constant` arrivals, key skew `floor(U^skew * keys)` |
| Reverse proxy (nginx)                                                    | `nginx.conf`          | link (no queueing modelled)                                                      |
| Application tier: `WORKERS` slots, `QUEUE` waiting places, 503 when full | `app.mjs`             | `app` node: `slots`, `waiting`                                                   |
| Optional LRU+TTL cache (`CACHE_SIZE`, `CACHE_TTL_MS`)                    | `app.mjs`             | `cache` node                                                                     |
| PostgreSQL behind a pool of `DB_POOL` connections                        | `app.mjs`, `init.sql` | `sql` node: `slots`                                                              |

The queue (job queue and worker) and circuit breaker needed by experiments E6 and E7 are **not built yet**; they are added
before those experiments run and registered with their own parameter measurements.

## Status: what has and has not been executed

- Executed (sandbox, no Docker): `app.mjs` and `loadgen.mjs` against a real PostgreSQL 16-class server on one machine. At 100
  requests/s all succeeded; at 3000 requests/s the bounded queue rejected about 2%. The generator and the app shared one
  CPU, so **no number from that run means anything about performance**; it only shows the tools work.
- **Not executed:** the Docker images, `docker-compose.yml`, `nginx.conf`. They need a first run on a real machine.
- No measurement for Phase 8 has been taken yet.

## Run (on the machine that will produce evidence)

```
docker compose -f validation/reference/docker-compose.yml up --build --wait
cd validation/reference && npm install && node loadgen.mjs --url http://127.0.0.1:8081/item/ --rate 100 --seconds 150 --warmup 30
curl http://127.0.0.1:8081/metrics      # service-time samples for isolated component measurement
curl http://127.0.0.1:8081/reset        # between conditions
```

`/metrics` returns the application's own service times (`serviceMs`) and database times (`dbMs`); use them for the
isolated component measurements the pre-registration requires, at low load, before any end-to-end comparison.

## Notes

- The database password in `docker-compose.yml` is a local-only development value; the database is not published to the host
  and the proxy binds to 127.0.0.1.
- Record the machine fingerprint (CPU model, cores, OS, Docker version) and image digests with every run.
