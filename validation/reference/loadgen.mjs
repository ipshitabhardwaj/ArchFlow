// Open-loop load generator. Arrivals follow a schedule fixed in advance; latency is measured from the INTENDED send
// time, so a slow server cannot hide its queueing by slowing the generator (coordinated omission).
// Usage: node loadgen.mjs --url http://host/item/ --rate 200 --seconds 150 --warmup 30 --arrival poisson --keys 100 --skew 2 --seed 1
const arg = (k, d) => {
  const i = process.argv.indexOf("--" + k);
  return i < 0 ? d : process.argv[i + 1];
};
const url = arg("url", "http://127.0.0.1:3000/item/");
const rate = Number(arg("rate", 100));
const seconds = Number(arg("seconds", 30));
const warmup = Number(arg("warmup", 5));
const arrival = arg("arrival", "poisson");
const keys = Number(arg("keys", 100));
const skew = Number(arg("skew", 1));
const timeoutMs = Number(arg("timeout", 10000));
let s = Number(arg("seed", 1)) >>> 0;
const rnd = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
};
const gap = () =>
  arrival === "poisson" ? (-Math.log1p(-rnd()) * 1000) / rate : 1000 / rate;

const results = []; // [intendedMs, status, latencyMs]
const inflight = new Set();
const start = performance.now();
let at = 0;
const horizon = seconds * 1000;

async function fire(intended) {
  const key = Math.floor(rnd() ** skew * keys);
  let status = 0;
  try {
    const r = await fetch(url + key, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    await r.arrayBuffer();
    status = r.status;
  } catch {
    status = -1; // timeout or connection failure
  }
  results.push([intended, status, performance.now() - start - intended]);
}

while (true) {
  at += gap();
  if (at >= horizon) break;
  const wait = at - (performance.now() - start);
  if (wait > 1) await new Promise((r) => setTimeout(r, wait));
  // If we are late we still send immediately but keep the INTENDED time as the clock origin.
  const p = fire(at).finally(() => inflight.delete(p));
  inflight.add(p);
}
await Promise.all(inflight);

const win = results.filter(([t]) => t >= warmup * 1000);
const ok = win
  .filter(([, st]) => st === 200)
  .map(([, , l]) => l)
  .sort((a, b) => a - b);
const pct = (p) =>
  ok.length ? ok[Math.max(0, Math.ceil((p * ok.length) / 100) - 1)] : null; // nearest rank, as the engine
const by = (f) => win.filter(([, st]) => f(st)).length;
const windowS = seconds - warmup;
console.log(
  JSON.stringify({
    config: {
      url,
      rate,
      seconds,
      warmup,
      arrival,
      keys,
      skew,
      seed: Number(arg("seed", 1)),
    },
    offered: win.length,
    offeredPerS: win.length / windowS,
    successPerS: ok.length / windowS,
    rejected: by((x) => x === 503),
    errors: by((x) => x === 500),
    timeouts: by((x) => x === -1),
    rejectedFraction: win.length ? by((x) => x === 503) / win.length : 0,
    latencyMs: {
      mean: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null,
      p50: pct(50),
      p95: pct(95),
      p99: pct(99),
    },
  }),
);
