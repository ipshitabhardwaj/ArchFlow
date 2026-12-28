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

## Measuring (what to run, in this order)

The compose stack was confirmed to come up healthy on the owner's Windows machine on 2026-12-28 (images pulled, db, app and
proxy healthy). No measurement has been run yet.

```
cd validation/reference
npm install
node experiments.mjs components --base http://127.0.0.1:8081 --rate 20 --seconds 120
```

This writes `validation/results/components-<time>.json`: service-time statistics (mean, coefficient of variation,
P50/P95/P99, Kolmogorov-Smirnov distance to exponential and lognormal fits, and the family chosen by the pre-registered rule:
smaller KS distance, or `empirical` when both exceed 0.1) for the application and for the database, with the machine
fingerprint. Run it with the cache disabled (`CACHE_SIZE=0`, the default).

Then the E1 load sweep (10 offered rates, 5 repetitions each; about 2 hours at the registered 150 s per run):

```
node experiments.mjs e1 --base http://127.0.0.1:8081 --service-ms <app mean from components>
```

Capacity is estimated as `WORKERS / mean service time`; pass `--capacity` instead to set it directly. Use `--seconds` and
`--warmup` only for a smoke test, never for evidence. Close other heavy programs while measuring, and do not run the load
generator on a machine that is also running the stack unless you accept that the generator competes for the same CPUs
(state it in the report if so).

The comparison with ArchFlow is a later step and uses parameters from the components file only.

## Notes

- The database password in `docker-compose.yml` is a local-only development value; the database is not published to the host
  and the proxy binds to 127.0.0.1.
- Record the machine fingerprint (CPU model, cores, OS, Docker version) and image digests with every run.
