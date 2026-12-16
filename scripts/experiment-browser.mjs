import { serve } from "../apps/web/serve.mjs";
import { chromium } from "playwright-core";
import { scenario } from "@archflow/contracts";
import { writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
const dir = "docs/experiments/evidence/";
const demos = JSON.parse(readFileSync(dir + "demos.json"));
const host = await serve(true);
const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
p.setDefaultTimeout(60000);
const info = {
  chrome: browser.version(),
  node: process.version,
  errors: [],
  timings: {},
  samples: [],
};
p.on("pageerror", (e) => {
  console.error(e);
  info.errors.push(String(e));
});
const button = (name) => p.getByRole("button", { name, exact: true });
const click = (name) => button(name).click();
const label = (name) =>
  ["Worker limit", "Reproducible suites", "Saved projects"].includes(name)
    ? p.getByRole("combobox", { name, exact: true })
    : p.getByLabel(name, { exact: true });
const shot = async (title) => {
  await p.waitForTimeout(240);
  await p.screenshot({ path: dir + title + ".png" });
};
const down = async (name) => {
  const [file] = await Promise.all([p.waitForEvent("download"), click(name)]);
  return readFileSync(await file.path(), "utf8");
};
const result = async () => JSON.parse(await down("JSON"));
const stop = async (n) => {
  await p
    .getByRole("status")
    .filter({ hasText: n + " selected · " + n + " stopped · 0 queued" })
    .waitFor();
  await p.waitForFunction(
    () => !document.querySelector("aside").innerText.includes("unsaved"),
  );
};
const measure = async (name, fn) => {
  const start = performance.now();
  await fn();
  info.timings[name] = performance.now() - start;
  console.log(name, info.timings[name]);
};
const submit = async (button, n, name) => {
  await measure(name, async () => {
    await click(button);
    await stop(n);
  });
  const rows = (await result()).runs;
  assert.ok(
    rows.every((t) => t.status === "completed"),
    rows.map((t) => t.status + " " + t.error),
  );
  return rows;
};
try {
  await p.addInitScript(() => {
    const c = (window.monitor = { active: 0, max: 0, gaps: [], started: 0 });
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        c.max = Math.max(c.max, ++c.active);
        c.started++;
      }
      terminate() {
        super.terminate();
        c.active--;
      }
    };
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      c.gaps.push(now - last);
      last = now;
    }, 25);
  });
  await p.goto(host.url);
  await p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("archflow.experiments", 1);
        req.onupgradeneeded = () =>
          req.result
            .createObjectStore("runs", { keyPath: "id" })
            .add({ id: "damaged", body: "broken", version: 1, bytes: 6 });
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
      }),
  );
  await p.goto(host.url + "/?lab");
  await button("Delete corrupt damaged").waitFor();
  p.on("dialog", (d) => d.accept());
  await click("Delete corrupt damaged");
  await label("Project name").fill("Research");
  await label("Experiment name").fill("SQL baseline");
  await label("Seeds").fill("42");
  const single = await submit("Run experiment", 1, "single");
  const config = JSON.parse(await down("Save configuration"));
  await click("Replay");
  await stop(2);
  assert.equal(
    (await result()).runs[1].reps[0].identity,
    single[0].reps[0].identity,
  );
  await click("Experiments");
  await click("Duplicate & edit");
  await label("Experiment name").fill("Replicated");
  await label("Seeds").fill("42,43,44");
  await submit("Run experiment", 1, "threeSeeds");
  await shot("experiment");
  await click("Test store.slots = 4");
  await stop(2);
  const pair = (await result()).runs;
  assert.ok(pair[1].metrics.find((m) => m.metric === "Success /s").delta > 0);
  await shot("comparison");
  await click("Experiments");
  await click("+ Sweep parameter");
  await label("Worker limit").selectOption("2");
  await submit("Run sweep", 4, "sweep");
  await click("Capacity planning");
  await p
    .getByText(/Highest pass/)
    .first()
    .waitFor();
  await shot("capacity");
  await click("Experiments");
  await label("Project name").fill("Commerce");
  await label("Reproducible suites").selectOption("6");
  for (let i = 0; i < 2; i++) {
    const rows = await submit("Run suite", 4, "commerce" + i);
    info.samples.push(
      await p.evaluate(() => ({
        heap: performance.memory?.usedJSHeapSize,
        usage: null,
        active: window.monitor.active,
      })),
    );
    for (const [j, t] of rows.entries())
      for (const [k, r] of t.reps.entries()) {
        const ref = demos[6].runs[j].replications[k];
        for (const key in ref.metrics) {
          const x = ref.metrics[key],
            y = r.metrics[key];
          assert.ok(
            x === y ||
              (x != null &&
                y != null &&
                Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x))),
          );
        }
      }
  }
  await click("Comparison");
  await p
    .getByText(/Nondominated/)
    .first()
    .waitFor();
  await p.getByText("Pareto frontier").scrollIntoViewIfNeeded();
  await shot("pareto");
  await measure("chart", async () => {
    await click("Observability");
    await p.locator("svg.plot circle").first().waitFor({ state: "attached" });
    await p.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
  });
  assert.equal(await p.locator("article").evaluate((el) => el.scrollTop), 0);
  await shot("series");
  await click("Trace explorer");
  await p.getByText("fork items", { exact: true }).first().waitFor();
  await shot("trace");
  assert.match(await down("CSV"), /Throughput|Success \/s/);
  assert.match(await down("HTML"), /Tested capacity/);
  await click("Experiments");
  await label("Reproducible suites").selectOption("7");
  const envelope = await submit("Run suite", 4, "capacitySuite");
  assert.deepEqual(
    envelope.map((t) => t.objective),
    ["pass", "pass", "pass", "fail"],
  );
  assert.equal((await result()).capacity[0].highest, 175);
  const upload = async (spec) =>
    p.locator('input[type="file"]').setInputFiles({
      name: "spec.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(spec)),
    });
  const g = scenario(12);
  g.workload.duration = 360000;
  g.limits.operations = 3000000;
  g.limits.events = 5000000;
  await upload({ ...config, manifest: g, name: "Large", project: "Stress" });
  await p.waitForFunction(
    () =>
      document.querySelector("article").innerText.includes("Copied snapshot") ||
      Array.from(document.querySelectorAll("input")).some(
        (v) => v.value === "Large",
      ),
  );
  const big = await submit("Run experiment", 1, "large");
  info.largeEvents = big[0].reps[0].events;
  assert.ok(info.largeEvents >= 1e6, String(info.largeEvents));
  await click("+ Sweep parameter");
  await label("Values").fill("350,400,450,500");
  await click("Run sweep");
  await button("Cancel all").waitFor();
  await p.waitForTimeout(180);
  await measure("cancel", async () => {
    await click("Cancel all");
    await stop(4);
  });
  assert.ok((await result()).runs.some((r) => r.status === "cancelled"));
  info.monitor = await p.evaluate(() => {
    const { gaps, ...c } = window.monitor;
    gaps.sort((a, b) => a - b);
    return {
      ...c,
      ticks: gaps.length,
      maxGap: gaps.at(-1),
      p95Gap: gaps[Math.floor(0.95 * gaps.length)],
    };
  });
  assert.equal(info.monitor.max, 2);
  assert.equal(info.monitor.active, 0);
  await p.reload();
  await p.getByRole("status").filter({ hasText: "1 selected" }).waitFor();
  await label("Saved projects").selectOption("Research");
  await p
    .locator("aside .item")
    .filter({ hasText: "SQL baseline" })
    .first()
    .waitFor();
  info.storage = await p.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("archflow.experiments");
        req.onsuccess = () => {
          const all = req.result
            .transaction("runs")
            .objectStore("runs")
            .getAll();
          all.onsuccess = () =>
            resolve({
              count: all.result.length,
              bytes: all.result.reduce((s, x) => s + x.bytes, 0),
              version: req.result.version,
            });
        };
      }),
  );
  assert.deepEqual(info.errors, []);
  writeFileSync(dir + "browser.json", JSON.stringify(info, null, 2));
  console.log(info);
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 1000));
  await shot("debug");
  throw e;
} finally {
  await browser.close();
  await host.close();
}
