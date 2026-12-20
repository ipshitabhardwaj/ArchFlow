// Bounded readiness polling for the public endpoints of a (re)started stack, with a diagnostic report.
// `docker compose up --wait` returns when container healthchecks pass, but the proxy can still answer 502/503 for a
// moment while upstreams re-register. Polling the public URLs the checks actually use removes that race without
// sleeping a fixed time, and says exactly what was and was not reachable when it gives up.
export async function waitReady({
  endpoints,
  timeoutMs = 120000,
  intervalMs = 500,
  maxIntervalMs = 2000,
  probe = defaultProbe,
  now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = () => {},
}) {
  const start = now();
  const last = new Map();
  let attempt = 0,
    wait = intervalMs;
  for (;;) {
    attempt++;
    const results = await Promise.all(
      endpoints.map(async (url) => [url, await probe(url)]),
    );
    for (const [url, r] of results)
      if (last.get(url) !== r.detail) {
        last.set(url, r.detail);
        log(
          `  readiness ${url}: ${r.detail} (attempt ${attempt}, ${now() - start} ms)`,
        );
      }
    if (results.every(([, r]) => r.ok))
      return { ok: true, attempts: attempt, elapsedMs: now() - start };
    if (now() - start + wait > timeoutMs)
      return {
        ok: false,
        attempts: attempt,
        elapsedMs: now() - start,
        report: results.map(([url, r]) => `${url}: ${r.detail}`),
      };
    await sleep(wait);
    wait = Math.min(maxIntervalMs, Math.round(wait * 1.5));
  }
}

async function defaultProbe(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return { ok: r.ok, detail: "HTTP " + r.status };
  } catch (e) {
    return { ok: false, detail: String(e?.cause?.code ?? e?.message ?? e) };
  }
}
