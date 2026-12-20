import { serve } from "../apps/web/serve.mjs";
import { chromium } from "playwright-core";

import { writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
const dir = "docs/chaos/evidence/";
const demos = JSON.parse(readFileSync(dir + "suites.json"));
const host = await serve(true);
const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
p.setDefaultTimeout(25000);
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

try {
  await p.addInitScript(() => {
    const gaps = [];
    window.monitor = gaps;
    let last = performance.now();
    setInterval(() => {
      gaps.push(performance.now() - last);
      last = performance.now();
    }, 25);
  });
  await p.goto(host.url + "/?lab");
  await p.getByText(/0 selected/).waitFor();
  await label("Experiment name").fill("Regional pool");
  await p.getByRole("combobox", { name: "Architecture" }).selectOption("1");
  await p.getByLabel(/Fault injection/).check();
  await click("Add fault");
  await label("Start ms").fill("1000");
  await label("Duration ms").fill("0");
  await click("Run experiment");
  await p.getByRole("alert").waitFor();
  assert.equal(await p.locator(".hist").count(), 0);
  await label("Duration ms").fill("1200");
  await label("Restart ms").fill("200");
  await p.getByLabel(/Health checks/).check();
  await p.getByLabel(/Autoscaling/).check();
  await label("Scale pool").selectOption("west");
  await label("Startup ms").fill("100");
  await label("Minimum instances").scrollIntoViewIfNeeded();
  await shot("designer");
  await measure("designerRun", async () => {
    await click("Run experiment");
    await stop(1);
  });
  const r = (await result()).runs[0];
  assert.equal(r.status, "completed");
  assert.equal(r.reps.length, 3);
  const evidence = r.reps[0].resilience;
  assert.equal(evidence.restoration, 2400);
  assert.ok(evidence.transitions.some((t) => t.event === "excluded"));
  assert.ok(evidence.decisions > 0);
  await click("Resilience");
  await click("Inspect 1250 ms");
  await p
    .getByText(/unavailable · excluded/)
    .first()
    .waitFor();
  await shot("timeline");
  await click("Experiments");
  await label("Reproducible suites").selectOption("108");
  info.matches = 0;
  for (let turn = 0; turn < 2; turn++) {
    await measure("commerce" + turn, async () => {
      await click("Run suite");
      await stop(2);
    });
    const runs = (await result()).runs;
    for (const [j, t] of runs.entries()) {
      assert.equal(t.status, "completed");
      for (const [k, rep] of t.reps.entries()) {
        const expected = demos[8].variants[j].reps[k];
        for (const key in expected.metrics) {
          const v = expected.metrics[key],
            x = rep.metrics[key];
          assert.ok(
            v === x ||
              (v != null &&
                x != null &&
                Math.abs(v - x) <= 1e-9 * Math.max(1, Math.abs(v))),
            key,
          );
        }
        assert.equal(rep.resilience.recovered, expected.resilience.recovered);
        info.matches++;
      }
    }
    info.samples.push(
      await p.evaluate(() => performance.memory?.usedJSHeapSize),
    );
  }
  await click("Comparison");
  await p
    .getByText("Time meeting service criteria", { exact: true })
    .first()
    .scrollIntoViewIfNeeded();
  await shot("comparison");
  assert.match(await down("CSV"), /Sustained recovery/);
  assert.match(await down("HTML"), /restoration/);
  await click("Experiments");
  const cfg = JSON.parse(await down("Save configuration"));
  cfg.manifest.workload.duration = 160000;
  cfg.manifest.limits.operations = 3000000;
  cfg.chaos.recovery.bin = 2000;
  cfg.name = "Cancellation fixture";
  await p.locator("input[type=file]").setInputFiles({
    name: "chaos.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(cfg)),
  });
  await p.waitForFunction(() =>
    Array.from(document.querySelectorAll("input")).some(
      (x) => x.value === "Cancellation fixture",
    ),
  );
  await click("Run experiment");
  await button("Cancel all").waitFor();
  await p.waitForTimeout(150);
  await measure("cancel", async () => {
    await click("Cancel all");
    await stop(1);
  });
  assert.equal((await result()).runs[0].status, "cancelled");
  info.heartbeat = await p.evaluate(() => {
    const a = window.monitor.sort((a, b) => a - b);
    return {
      ticks: a.length,
      p95: a[Math.floor(a.length * 0.95)],
      max: a.at(-1),
    };
  });
  await p.reload();
  await p.locator("aside .item").filter({ hasText: "Regional pool" }).click();
  assert.equal((await result()).runs[0].reps[0].identity, r.reps[0].identity);
  await click("Replay");
  await stop(2);
  assert.equal((await result()).runs[1].reps[0].identity, r.reps[0].identity);
  assert.deepEqual(info.errors, []);
  writeFileSync(dir + "browser.json", JSON.stringify(info, null, 2));
  console.log(info);
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 650));
  throw e;
} finally {
  await browser.close();
  await host.close();
}
