// Reference application tier: bounded worker pool, bounded wait queue, LRU+TTL cache, PostgreSQL behind a pool.
// Each limit maps to one ArchFlow parameter: WORKERS -> app.slots, QUEUE -> app.waiting, DB_POOL -> sql.slots.
import http from "node:http";
import pg from "pg";

const num = (k, d) =>
  process.env[k] === undefined ? d : Number(process.env[k]);
const cfg = {
  port: num("PORT", 3000),
  workers: num("WORKERS", 8),
  queue: num("QUEUE", 64),
  dbPool: num("DB_POOL", 8),
  cacheSize: num("CACHE_SIZE", 0), // 0 disables the cache
  cacheTtlMs: num("CACHE_TTL_MS", 60000),
  dbUrl:
    process.env.DATABASE_URL ??
    "postgres://postgres:postgres@localhost:5432/postgres",
  keepSamples: num("KEEP_SAMPLES", 20000),
};
const pool = new pg.Pool({ connectionString: cfg.dbUrl, max: cfg.dbPool });

let active = 0;
const waiting = [];
const stats = {
  requests: 0,
  ok: 0,
  rejected: 0,
  errors: 0,
  cacheHits: 0,
  cacheMisses: 0,
  peakQueue: 0,
};
const serviceMs = []; // time from worker acquisition to response, for isolated component measurement
const dbMs = [];
const keep = (arr, v) => {
  if (arr.length < cfg.keepSamples) arr.push(v);
};

const cache = new Map(); // insertion order = recency
const cacheGet = (k, now) => {
  const e = cache.get(k);
  if (!e) return undefined;
  if (e.exp <= now) {
    cache.delete(k);
    return undefined;
  }
  cache.delete(k);
  cache.set(k, e);
  return e.v;
};
const cachePut = (k, v, now) => {
  if (cfg.cacheSize <= 0) return;
  cache.set(k, { v, exp: now + cfg.cacheTtlMs });
  while (cache.size > cfg.cacheSize) cache.delete(cache.keys().next().value);
};

const acquire = () =>
  new Promise((resolve) => {
    if (active < cfg.workers) {
      active++;
      resolve(true);
    } else if (waiting.length < cfg.queue) {
      waiting.push(resolve);
      stats.peakQueue = Math.max(stats.peakQueue, waiting.length);
    } else resolve(false);
  });
const release = () => {
  const next = waiting.shift();
  if (next) next(true);
  else active--;
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/healthz") return void res.end("ok");
  if (url.pathname === "/metrics") {
    res.setHeader("content-type", "application/json");
    return void res.end(
      JSON.stringify({
        cfg: { ...cfg, dbUrl: undefined },
        stats,
        serviceMs,
        dbMs,
      }),
    );
  }
  if (url.pathname === "/reset") {
    Object.keys(stats).forEach((k) => (stats[k] = 0));
    serviceMs.length = 0;
    dbMs.length = 0;
    cache.clear();
    return void res.end("reset");
  }
  const m = /^\/item\/(\d+)$/.exec(url.pathname);
  if (!m) {
    res.statusCode = 404;
    return void res.end();
  }
  stats.requests++;
  if (!(await acquire())) {
    stats.rejected++;
    res.statusCode = 503;
    return void res.end("busy");
  }
  const t0 = performance.now();
  try {
    const id = Number(m[1]);
    const now = Date.now();
    let body = cacheGet(id, now);
    if (body === undefined) {
      stats.cacheMisses++;
      const d0 = performance.now();
      const r = await pool.query("SELECT payload FROM items WHERE id = $1", [
        id,
      ]);
      keep(dbMs, performance.now() - d0);
      body = r.rows[0]?.payload ?? "";
      cachePut(id, body, now);
    } else stats.cacheHits++;
    stats.ok++;
    res.end(body);
  } catch {
    stats.errors++;
    res.statusCode = 500;
    res.end("error");
  } finally {
    keep(serviceMs, performance.now() - t0);
    release();
  }
});
server.listen(cfg.port, () =>
  console.log(
    `reference app on :${cfg.port}`,
    JSON.stringify({ ...cfg, dbUrl: undefined }),
  ),
);
