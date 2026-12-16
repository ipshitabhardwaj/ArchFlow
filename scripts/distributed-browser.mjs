import { serve } from "../apps/web/serve.mjs";
import { chromium } from "playwright-core";
import { Distributed } from "@archflow/simulation-engine";
import { scenario } from "@archflow/contracts";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
const dir = "docs/distributed/";
mkdirSync(dir, { recursive: true });
const host = await serve(true);
const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const log = {
  chrome: browser.version(),
  node: process.version,
  runs: [],
  errors: [],
};
p.on("pageerror", (e) => {
  console.log(e);
  log.errors.push(e.message);
});
p.setDefaultTimeout(20000);
const click = (name) => p.getByRole("button", { name, exact: true }).click();
const state = (s) =>
  p.getByRole("status").filter({ hasText: s }).first().waitFor();
const example = (i) =>
  p.getByLabel("Distributed example").selectOption(String(i));
const shot = async (name) => {
  await p.waitForTimeout(450);
  await p.screenshot({ path: dir + name + ".png" });
};
async function down(name) {
  const pending = p.waitForEvent("download");
  await click(name);
  return JSON.parse(readFileSync(await (await pending).path(), "utf8"));
}
const load = async (g) => {
  await p.locator("input[type=file]").setInputFiles({
    name: "graph.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(g)),
  });
  await p.waitForTimeout(300);
};
async function run(i, reason = "Completed") {
  await click("Run");
  await state(reason);
  assert.equal(await p.getByText(/Earlier run/).count(), 0);
  const bounds = await p.locator(".dock .panel").boundingBox();
  assert.ok(bounds && bounds.height > 100 && bounds.y + bounds.height <= 901);
  const r = await down("Result"),
    ref = new Distributed(r.manifest).run();
  if (typeof i === "number") assert.deepEqual(r.manifest, scenario(i));
  let delta = 0;
  function cmp(a, b) {
    if (typeof a === "number") {
      const d = Math.abs(a - b);
      assert.ok(
        Number.isInteger(a) ? a === b : d <= 1e-9 * Math.max(1, Math.abs(a)),
      );
      delta = Math.max(delta, d);
    } else if (a && typeof a === "object") {
      assert.deepEqual(Object.keys(a), Object.keys(b));
      for (const k in a) cmp(a[k], b[k]);
    } else assert.equal(a, b);
  }
  cmp(ref, r);
  const timing = await p.evaluate(() => window.timing);
  assert.ok(timing.module && timing.ready > 0);
  log.runs.push({
    i,
    delta,
    reason: r.reason,
    processed: r.processed,
    ...timing,
  });
  console.log(i, r.reason, delta);
  return r;
}
try {
  await p.addInitScript(() => {
    const W = window.Worker;
    window.Worker = class extends W {
      constructor(url, options) {
        super(url, options);
        const t = (window.timing = {
          module: options.type === "module",
          updates: 0,
          gap: 0,
          ticks: 0,
          maxBytes: 0,
        });
        const start = performance.now();
        let last = start;
        const timer = setInterval(() => {
          const now = performance.now();
          t.gap = Math.max(t.gap, now - last);
          last = now;
          t.ticks++;
        }, 10);
        this.addEventListener("message", ({ data }) => {
          const now = performance.now();
          if (data.kind === "ready") t.ready = now - start;
          if (data.kind === "progress") t.updates++;
          if (data.info?.reason) {
            t.end = now - start;
            t.gap = Math.max(t.gap, now - last);
            clearInterval(timer);
            if (data.kind === "cancelled") t.cancel = now - t.sent;
          }
          t.maxBytes = Math.max(t.maxBytes, JSON.stringify(data).length);
        });
      }
      postMessage(c) {
        if (c.kind === "cancel") window.timing.sent = performance.now();
        super.postMessage(c);
      }
    };
  });
  await p.goto(host.url);
  await click("Distributed");
  await state("Idle");
  await example(1);
  const first = await run(1);
  await click("Stations");
  await p.getByText(/→ east 1,000/).waitFor();
  await shot("routing");
  await click("Reset");
  await p.getByTestId("infra-router").click();
  await p.getByLabel("policy", { exact: true }).selectOption("weighted");
  await click("backend → east");
  await p.getByLabel("weight", { exact: true }).fill("3");
  await p.getByLabel("weight", { exact: true }).press("Enter");
  const w = await run("weighted");
  assert.equal(w.components[1].routes.east, 1500);
  await click("Cache");
  assert.ok(
    await p.getByRole("button", { name: "Run", exact: true }).isDisabled(),
  );
  await click("Undo");
  const doc = await down("Project");
  await p.reload();
  await state("Idle");
  assert.deepEqual(await down("Project"), doc);
  await example(0);
  await load(doc);
  assert.deepEqual(await down("Project"), doc);
  await example(3);
  await run(3);
  await click("Stations");
  await p
    .getByText(/hits .*misses|misses .*hits/)
    .first()
    .waitFor();
  await shot("cache");
  for (const i of [6, 8, 9, 10, 11, 12, 13]) {
    await example(i);
    const r = await run(i);
    if (i === 6) {
      assert.ok(r.counts.acked > 0);
      await shot("jobs");
    }
    if (i === 8 || i === 10 || i === 11) {
      await click("Trace");
      await p
        .locator(".pathRow")
        .filter({
          hasText: i === 8 ? /retry in/ : i === 10 ? /open/ : /join all/,
        })
        .first()
        .scrollIntoViewIfNeeded();
      await shot("trace" + i);
    }
    if (i === 9) assert.equal(r.counts.rejected, 90);
    if (i === 12) {
      await click("Library");
      await click("Inspector");
      await shot("commerce");
      await click("Library");
      await click("Inspector");
    }
  }
  await example(1);
  assert.deepEqual(await run(1), first);
  const m = scenario(12);
  m.workload.duration = 2000000;
  m.limits.events = 50000000;
  m.limits.operations = 10000000;
  await load(m);
  await click("Run");
  await state("Running");
  await click("Experiment");
  await p.waitForTimeout(300);
  await click("Pause");
  await state("Paused");
  await click("Resume");
  await state("Running");
  await click("Cancel");
  await state("Cancelled");
  log.cancel = await p.evaluate(() => window.timing);
  assert.ok(log.cancel.ticks > 0);
  await click("Reset");
  m.limits.operations = 15;
  await load(m);
  await run("limit", "Limited");
  await click("Reset");
  await example("");
  await click("Load balancer");
  await click("Application pool");
  await p.getByTestId("infra-web").click();
  await p.getByLabel("Connect next").selectOption("balance1");
  await p.getByTestId("infra-balance1").click();
  await p.getByLabel("Connect backend").selectOption("app1");
  await run("new graph");
  assert.deepEqual(log.errors, []);
  writeFileSync(dir + "browser.json", JSON.stringify(log, null, 2));
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 1100));
  await shot("debug");
  throw e;
} finally {
  await browser.close();
  await host.close();
}
