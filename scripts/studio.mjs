import { chromium } from "playwright-core";
import { serve } from "../apps/web/serve.mjs";
import {
  Simulation,
  engineVersion,
  canonical,
} from "@archflow/simulation-engine";
import { parseManifest } from "@archflow/contracts";
import { createHash } from "node:crypto";
import {
  writeFileSync,
  readFileSync,
  mkdirSync,
  readdirSync,
  statSync,
} from "node:fs";
import assert from "node:assert/strict";
const dir = "docs/distributed/serial/";
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const log = {
  chrome: browser.version(),
  node: process.version,
  engineVersion,
  checks: [],
  runs: [],
  build: Object.fromEntries(
    readdirSync("apps/web/dist/assets").map((f) => [
      f,
      statSync("apps/web/dist/assets/" + f).size,
    ]),
  ),
};
function pass(name) {
  log.checks.push(name);
  console.log(name);
}
const input = (name) =>
  parseManifest(readFileSync("examples/" + name + ".json", "utf8"));
async function test(prod) {
  const host = await serve(prod);
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  const errors = [];
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 140));
  });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const state = (name) =>
    page
      .locator(".state")
      .filter({ hasText: new RegExp("^" + name + "$") })
      .waitFor({ timeout: 20000 });
  const field = (name) => page.getByLabel(name, { exact: true }).first();
  const shot = async (name) => {
    await page.waitForTimeout(260);
    await page.screenshot({ path: dir + name + ".png" });
  };
  const upload = async (m) =>
    page.locator("input[type=file]").setInputFiles({
      name: "project.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(m)),
    });
  async function download(label) {
    await click("Export");
    const pending = page.waitForEvent("download");
    await click(label);
    return JSON.parse(readFileSync(await (await pending).path(), "utf8"));
  }
  async function check(name, expected) {
    const payload = await download("Completed result");
    const r = payload.result;
    if (expected) assert.deepEqual(r.manifest, expected);
    const reference = new Simulation(r.manifest).run();
    assert.equal(reference.complete, true);
    const hash = (result) =>
      createHash("sha256").update(canonical(result)).digest("hex");
    assert.equal(hash(r), payload.fingerprint);
    let delta = 0;
    function compare(a, b) {
      if (typeof a === "number") {
        const diff = Math.abs(a - b);
        assert.ok(
          Number.isInteger(a) && Number.isInteger(b)
            ? diff === 0
            : diff <= 1e-9 * Math.max(1, Math.abs(a)),
        );
        delta = Math.max(delta, diff);
      } else if (a && typeof a === "object") {
        assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
        for (const k of Object.keys(a)) compare(a[k], b[k]);
      } else assert.equal(a, b);
    }
    compare(reference, r);
    const stats = await page.evaluate(() => window.stats);
    assert.ok(stats.ready > 0 && stats.end > 0);
    assert.equal(stats.module, true);
    log.runs.push({
      name,
      prod,
      hash: payload.fingerprint,
      nodeHash: hash(reference),
      delta,
      events: r.processed,
      global: r.global,
      throughput: r.observation.throughput,
      p95: r.observation.latency.p95Ms,
      dropRate: r.observation.dropRate,
      components: r.components.map((c) => [c.id, c.utilization, c.rejections]),
      ...stats,
    });
    pass((prod ? "production " : "development ") + name + " Worker parity");
    return r;
  }
  const run = async () => {
    await click("Run simulation");
    await state("Completed");
  };
  try {
    await page.addInitScript(() => {
      const Native = window.Worker;
      window.Worker = class extends Native {
        constructor(url, opts) {
          super(url, opts);
          if (!String(url).includes("simulation.worker")) return;
          const start = performance.now();
          window.workerTest = this;
          const s = (window.stats = {
            module: opts?.type === "module",
            ticks: 0,
            gap: 0,
            progress: 0,
            maxBytes: 0,
            ready: 0,
            end: 0,
            updates: [],
          });
          let last = start;
          const id = setInterval(() => {
            const n = performance.now();
            s.gap = Math.max(s.gap, n - last);
            last = n;
            s.ticks++;
          }, 10);
          this.addEventListener("message", (e) => {
            const now = performance.now(),
              p = e.data;
            if (!e.isTrusted) return;
            s.maxBytes = Math.max(
              s.maxBytes,
              new TextEncoder().encode(JSON.stringify(p)).length,
            );
            window.lastPacket = p;
            if (p.kind === "ready") s.ready = now - start;
            if (p.kind === "progress") {
              s.progress++;
              s.updates.push(now - start);
            }
            if (p.info?.reason) {
              clearInterval(id);
              s.end = now - start;
              s.cpu = p.cpu;
              s.gap = Math.max(s.gap, now - last);
              if (p.kind === "cancelled") s.cancel = now - s.cancelSent;
            }
          });
          this.stopTimer = () => clearInterval(id);
        }
        postMessage(m, ...args) {
          if (m.kind === "cancel") window.stats.cancelSent = performance.now();
          return super.postMessage(m, ...args);
        }
        terminate() {
          this.stopTimer?.();
          return super.terminate();
        }
      };
    });
    await page.goto(host.url);
    await page.getByTestId("node-api").waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll(".react-flow__edge").length === 2,
    );
    await page.evaluate(() => document.fonts.ready);
    log[prod ? "productionStartupMs" : "devStartupMs"] = await page.evaluate(
      () => performance.now(),
    );
    if (prod) await shot("initial");
    await run();
    const standard = await check("standard", input("manifest"));
    if (!prod) {
      assert.deepEqual(errors, []);
      return;
    }
    await shot("standard");
    await click("Traces");
    await page.locator(".segment").first().waitFor();
    await shot("traces");
    await page.locator(".segment").last().click();
    assert.ok(await field("Connection pool").isVisible());
    pass("trace waterfall and station focus");
    await click("Database overload");
    await run();
    await page.getByText(/9,701 rejected/).waitFor();
    await shot("overload");
    const hot = await check("overload", input("overload"));
    assert.equal(hot.components[1].utilization, 1);
    await page.getByTestId("node-orders").click();
    await shot("inspector");
    const pool = field("Connection pool");
    await pool.fill("8");
    await pool.press("Enter");
    await page.getByText(/Earlier result/).waitFor();
    pass("stale model warning");
    await run();
    const changed = await check("edited pool");
    assert.equal(changed.manifest.architecture.nodes[2].connections, 8);
    assert.ok(changed.global.dropped < hot.global.dropped);
    for (const name of [
      "Expanded SQL pool",
      "Application bottleneck",
      "Balanced pipeline",
    ]) {
      await click(name);
      await run();
      const r = await check(name);
      if (name === "Expanded SQL pool") assert.deepEqual(r, changed);
      if (name === "Application bottleneck")
        assert.ok(r.components[0].rejections > 0);
    }
    await click("Standard workload");
    await run();
    assert.deepEqual(await check("same runtime replay"), standard);
    await click("Reset simulation");
    await field("Execution mode").selectOption("100");
    await click("Run simulation");
    await state("Running");
    await page.waitForTimeout(350);
    await click("Pause");
    await state("Paused");
    await shot("paused");
    const paused = await page.evaluate(() => window.lastPacket.info.processed);
    await page.evaluate(() =>
      window.workerTest.dispatchEvent(
        new MessageEvent("message", {
          data: {
            ...window.lastPacket,
            session: "stale",
            id: 99999,
            kind: "completed",
          },
        }),
      ),
    );
    await state("Paused");
    await click("Step one event");
    await page.waitForFunction(
      (n) => window.lastPacket.info.processed === n + 1,
      paused,
    );
    await click("Resume");
    await state("Running");
    await click("Cancel simulation");
    await state("Cancelled");
    log.cancelMs = await page.evaluate(() => window.stats.cancel);
    pass("pause, stale response, step, resume, cancel");
    await click("Reset simulation");
    await click("Step one event");
    await state("Paused");
    await page.evaluate(() =>
      window.workerTest.dispatchEvent(
        new MessageEvent("message", {
          data: { session: window.lastPacket.session, id: 1000, kind: "bad" },
        }),
      ),
    );
    await state("Worker failure");
    await click("Reset simulation");
    await field("Execution mode").selectOption("0");
    pass("malformed response recovery");
    await click("New project");
    await click("Add Traffic source");
    assert.ok(await btn("Run simulation").isDisabled());
    await click("Add Application server");
    await shot("invalid");
    await click("Add SQL database");
    await page.getByTestId("node-client1").click();
    await field("Connect to").selectOption("app1");
    await page.getByTestId("node-app1").click();
    await field("Connect to").selectOption("sql1");
    await click("Undo (Ctrl+Z)");
    assert.ok(await btn("Run simulation").isDisabled());
    await click("Redo (Ctrl+Shift+Z)");
    const project = await download("Editor project"),
      manifest = await download("Executable manifest");
    assert.deepEqual(project.model, manifest);
    const block = page.locator('.react-flow__node[data-id="app1"]');
    await block.focus();
    await block.press("ArrowDown");
    assert.equal(
      (await download("Editor project")).layout[1].y,
      project.layout[1].y + 10,
    );
    await click("Undo (Ctrl+Z)");
    const box = await block.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y + 90, { steps: 8 });
    await page.mouse.up();
    assert.ok(
      (await download("Editor project")).layout[1].y > project.layout[1].y,
    );
    assert.deepEqual(await download("Executable manifest"), manifest);
    await click("Undo (Ctrl+Z)");
    assert.deepEqual(await download("Editor project"), project);
    pass("keyboard and pointer movement transactions preserve manifest");
    await run();
    await check("new chain", manifest);
    await page.reload();
    await page.getByTestId("node-app1").waitFor();
    assert.deepEqual(await download("Editor project"), project);
    await upload(input("manifest"));
    await page.getByTestId("node-api").waitFor();
    await upload(project);
    await page.getByTestId("node-app1").waitFor();
    assert.deepEqual(await download("Editor project"), project);
    pass("create, connect, validation, undo, redo, import, export, refresh");
    await upload({ version: 9 });
    await page.getByText(/Import failed/).waitFor();
    await click("Dismiss");
    await click("Standard workload");
    await page.setViewportSize({ width: 1152, height: 720 });
    await shot("laptop");
    await page.setViewportSize({ width: 1440, height: 900 });
    const m = structuredClone(input("manifest"));
    m.workload.durationMs = 2400000;
    m.limits.maxEvents = 3000000;
    await upload(m);
    await page.waitForFunction(
      () =>
        JSON.parse(
          localStorage.getItem(
            "archflow.v1." + localStorage.getItem("archflow.current"),
          ),
        ).model.workload.durationMs === 2400000,
    );
    await click("Run simulation");
    await state("Running");
    const time = performance.now();
    await click("Components");
    await page.getByText("Busy slots").waitFor();
    log.interactionMs = performance.now() - time;
    await state("Running");
    await click("Overview");
    await state("Completed");
    await check("large", m);
    assert.ok(log.runs.at(-1).ticks > 0);
    await click("Standard workload");
    await click("Run simulation");
    await click("Reset simulation");
    await run();
    await click("Reset simulation");
    await field("Execution mode").selectOption("25");
    await click("Run simulation");
    await state("Running");
    await click("Pause");
    await state("Paused");
    await field("Execution mode").selectOption("0");
    await click("Resume");
    await state("Completed");
    assert.deepEqual(await check("paced to fast replay"), standard);
    pass("responsive while executing, rapid reset and rerun");
    const limited = structuredClone(input("manifest"));
    limited.limits.maxPending = 1;
    await upload(limited);
    await page.waitForTimeout(200);
    await click("Run simulation");
    await state("Resource limit");
    await page.getByText(/Incomplete experiment/).waitFor();
    await click("Reset simulation");
    pass("limited run clearly labeled");
    assert.deepEqual(errors, []);
    pass("no uncaught page errors");
  } catch (e) {
    await page.screenshot({ path: "coverage/last-failure.png" });
    console.log((await page.locator("body").innerText()).slice(-500));
    throw e;
  } finally {
    await page.close();
    await host.close();
  }
}
try {
  await test(false);
  await test(true);
  writeFileSync(dir + "verification.json", JSON.stringify(log, null, 2));
  console.log("PASS", log.checks.length);
} finally {
  await browser.close();
}
