import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright-core";
import { existsSync, writeFileSync } from "node:fs";
import { Simulation } from "@archflow/simulation-engine";
import { streams } from "../packages/simulation-engine/dist/random.js";
import { load, digest, identity, verify } from "./headless.mjs";
import assert from "node:assert/strict";
const source = (
  await build({
    entryPoints: ["tests/worker/fixture.mjs"],
    platform: "browser",
    target: "es2022",
    bundle: true,
    write: false,
    format: "iife",
  })
).outputFiles[0].text;
const base = load("manifest");
const manifest = {
  ...base,
  workload: { ...base.workload, durationMs: 600000 },
  limits: { ...base.limits, maxEvents: 1000000 },
};
const expected = new Simulation(manifest).run();
verify(expected);
const records = [];
const variants = [
  [chromium, "chrome"],
  [chromium, "msedge"],
  ...[chromium, firefox, webkit]
    .filter((t) => existsSync(t.executablePath()))
    .map((t) => [t, undefined]),
];
for (const [type, channel] of variants) {
  const browser = await type.launch({ headless: true, channel });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.error(e));
    page.on("console", (m) => console.log(m.text()));
    const evidence = await page.evaluate(
      async ({ source, manifest }) => {
        const url = URL.createObjectURL(
          new Blob([source], { type: "text/javascript" }),
        );
        const worker = new Worker(url);
        const rpc = (command) =>
          new Promise((resolve, reject) => {
            const timeout = setTimeout(
              () => reject(Error("worker timeout")),
              15000,
            );
            worker.onmessage = (e) => {
              clearTimeout(timeout);
              resolve(e.data);
            };
            worker.onerror = (e) => {
              clearTimeout(timeout);
              reject(Error(e.message));
            };
            worker.postMessage(
              command === "init" ? { command, manifest } : { command },
            );
          });
        let ticks = 0,
          maxGapMs = 0;
        const clock = () => performance.now();
        await rpc("init");
        await rpc("batch");
        const paused = await rpc("pause");
        const frozen = await rpc("batch");
        await rpc("resume");
        const resumed = await rpc("batch");
        const before = clock(),
          cancelled = await rpc("cancel"),
          cancelMs = clock() - before;
        await rpc("init");
        let last = clock();
        const timer = setInterval(() => {
          const now = clock();
          maxGapMs = Math.max(maxGapMs, now - last);
          last = now;
          ticks++;
        }, 5);
        let result,
          batches = 0;
        do {
          result = await rpc("batch");
          batches++;
        } while (!result.reason && batches < 250);
        clearInterval(timer);
        maxGapMs = Math.max(maxGapMs, clock() - last);
        worker.terminate();
        URL.revokeObjectURL(url);
        return {
          ticks,
          maxGapMs,
          cancelMs,
          batches,
          paused,
          frozen,
          resumed,
          cancelled,
          result,
        };
      },
      { source, manifest },
    );
    const { result, paused, frozen, resumed, cancelled, ...timing } = evidence;
    verify(result);
    assert.deepEqual(frozen, paused);
    assert.equal(paused.state, "paused");
    assert.ok(resumed.processed > paused.processed);
    assert.equal(cancelled.processed, resumed.processed);
    assert.equal(cancelled.reason, "cancelled");
    assert.equal(cancelled.complete, false);
    assert.ok(timing.ticks > 0);
    let maxDiff = 0;
    const differences = [];
    function compare(a, b, key = "") {
      if (typeof a === "number") {
        const diff = Math.abs(a - b);
        if (diff) differences.push({ key, node: a, browser: b });
        maxDiff = Math.max(diff, maxDiff);
        assert.ok(
          Number.isInteger(a) && Number.isInteger(b)
            ? a === b
            : diff <= 1e-9 * Math.max(1, Math.abs(a)),
          key,
        );
      } else if (a && typeof a === "object") {
        assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
        for (const k of Object.keys(a)) compare(a[k], b[k], key + "." + k);
      } else assert.equal(a, b, key);
    }
    compare(expected, result);
    // Isolate the runtime math difference by substituting only the browser's
    // log1p values for the two random streams in a separate diagnostic replay.
    const inputs = [];
    for (const [id, rng] of streams(manifest))
      if (id !== "api")
        for (let i = 0; i < expected.global.generated + 2; i++)
          inputs.push(-rng.uniform());
    const replacements = new Map();
    for (let i = 0; i < inputs.length; i += 8192) {
      const xs = inputs.slice(i, i + 8192);
      const ys = await page.evaluate((xs) => xs.map((x) => Math.log1p(x)), xs);
      xs.forEach((x, j) => {
        if (Math.log1p(x) !== ys[j]) replacements.set(x, ys[j]);
      });
    }
    const native = Math.log1p;
    let diagnostic;
    try {
      Math.log1p = (x) => replacements.get(x) ?? native(x);
      diagnostic = digest(new Simulation(manifest).run());
    } finally {
      Math.log1p = native;
    }
    const record = {
      channel: channel ?? type.name(),
      version: browser.version(),
      events: result.processed,
      ...timing,
      paused: paused.processed,
      resumed: resumed.processed,
      cancelled: cancelled.processed,
      hash: digest(result),
      exact: digest(result) === digest(expected),
      maxDiff,
      differences,
      logDifferences: replacements.size,
      diagnosticMatch: diagnostic === digest(result),
    };
    records.push(record);
    console.log(record);
  } finally {
    await browser.close();
  }
}
writeFileSync(
  "docs/audits/data/browser.json",
  JSON.stringify(
    { identity, manifest, nodeHash: digest(expected), records },
    null,
    2,
  ),
);
