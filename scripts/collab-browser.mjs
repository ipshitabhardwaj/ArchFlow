// Multi-context browser verification of Phase 6 against REAL services (PostgreSQL via pgserver, FastAPI, the collab
// service) and the built web app. Every step drives the UI; the backend is only used to read ground truth.
//
//   pnpm build && node scripts/collab-browser.mjs
//
// Requires Google Chrome (playwright channel "chrome"), Python with backend/requirements-dev.txt (ARCHFLOW_PYTHON),
// and free ports 4182 (web) and 1235 (collab). Writes docs/collab/browser/{log.json,*.png}. Not executed in the
// authoring sandbox (no browser available); see docs/collab/verification.md for the exact status.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const out = "docs/collab/browser/";
mkdirSync(out, { recursive: true });
const python =
  process.env.ARCHFLOW_PYTHON ??
  (process.platform === "win32" ? "python" : "python3");
const WEB = "http://127.0.0.1:4182";
const log = {
  startedAt: new Date().toISOString(),
  node: process.version,
  steps: [],
  errors: [],
};
const children = [];
const step = async (name, f) => {
  const t = Date.now();
  try {
    await f();
    log.steps.push({ name, ok: true, ms: Date.now() - t });
    console.log("ok  ", name);
  } catch (e) {
    log.steps.push({ name, ok: false, error: String(e).slice(0, 400) });
    console.error("FAIL", name, e);
    throw e;
  }
};

function start(cmd, args, env, ready) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "inherit"],
    });
    children.push(p);
    let buf = "";
    p.stdout.on("data", (d) => {
      buf += d;
      const m = ready.exec(buf);
      if (m) resolve({ p, match: m });
    });
    p.on("exit", (c) => reject(new Error(`${cmd} exited ${c} before ready`)));
  });
}
const stop = (p) =>
  new Promise((r) => {
    p.removeAllListeners("exit");
    p.once("exit", r);
    p.kill("SIGTERM");
    setTimeout(r, 3000);
  });

const { match } = await start(
  python,
  ["backend/scripts/run_test_stack.py"],
  { ARCHFLOW_CORS_ORIGINS: WEB },
  /READY (\{.*\})/,
);
const stack = JSON.parse(match[1]);
process.env.ARCHFLOW_API_URL = stack.api;
process.env.ARCHFLOW_COLLAB_URL = "http://127.0.0.1:1235";
const collabEnv = {
  ARCHFLOW_INTERNAL_SECRET: stack.secret,
  ARCHFLOW_API_URL: stack.api,
  ARCHFLOW_CORS_ORIGINS: WEB,
  COLLAB_PORT: "1235",
};
const startCollab = () =>
  start(
    "node",
    ["services/collab/dist/main.js"],
    collabEnv,
    /"event":"listening"/,
  );
let collab = (await startCollab()).p;
const { serve } = await import("../apps/web/serve.mjs");
const web = await serve(true);

const browser = await chromium.launch({ channel: "chrome" });
log.chrome = browser.version();
const people = {};
const pass = "browser test passphrase";
async function person(name) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => log.errors.push(name + ": " + e.message));
  people[name] = { context, page, email: `${name}-${Date.now()}@example.com` };
  return people[name];
}
const shot = async (who, n) => who.page.screenshot({ path: `${out}${n}.png` });
const testid = (p, id) => p.getByTestId(id);
const synced = (p) =>
  p.locator('[data-testid="sync-status"][data-status="synced"]').waitFor();
const nodeIds = (p) =>
  p
    .locator('[data-testid^="infra-"]')
    .evaluateAll((els) => els.map((e) => e.dataset.testid.slice(6)).sort());

// Component ids are owned by the document (the example graph uses "east"/"west" for its application pool), so the
// suite selects by the rendered component kind (the studio renders class "infra <kind>"), never by an id prefix.
const idsOfKind = (p, kind) =>
  p
    .locator('[data-testid^="infra-"].' + kind)
    .evaluateAll((els) => els.map((e) => e.dataset.testid.slice(6)).sort());

async function register(who, display) {
  const p = who.page;
  await p.goto(WEB + "/?collab");
  await p.getByRole("button", { name: "Create an account" }).click();
  await p.getByLabel("Display name").fill(display);
  await p.getByLabel("Email").fill(who.email);
  await p.getByLabel("Password").fill(pass);
  await p.getByRole("button", { name: "Register" }).click();
  await testid(p, "whoami").waitFor();
}
const openProject = async (who, name) => {
  await who.page.goto(WEB + "/?collab&e2e");
  await testid(who.page, "open-" + name).click();
  await synced(who.page);
  await who.page.locator('[data-testid^="infra-"]').first().waitFor();
};
// Bounded condition poll (not a fixed sleep): resolves as soon as `f` is true, fails with `what` after `ms`.
async function until(f, what, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await f()) return;
    if (Date.now() > end) throw new Error("timed out waiting for: " + what);
    await new Promise((r) => setTimeout(r, 100));
  }
}
const field = async (who, id, label, value) => {
  await testid(who.page, "infra-" + id).click();
  const input = who.page
    .getByRole("spinbutton", { name: label, exact: true })
    .first();
  await input.fill(String(value));
  await input.press("Enter");
};
const fieldValue = async (who, id, label) => {
  await testid(who.page, "infra-" + id).click();
  return who.page
    .getByRole("spinbutton", { name: label, exact: true })
    .first()
    .inputValue();
};
// No two components may overlap on screen on a given client (concurrent creation must not hide a component).
async function assertNoOverlap(who, label) {
  const rects = await who.page
    .locator('[data-testid^="infra-"]')
    .evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return {
          id: e.dataset.testid,
          l: r.left,
          t: r.top,
          r: r.right,
          b: r.bottom,
        };
      }),
    );
  for (const [i, a] of rects.entries())
    for (const b of rects.slice(i + 1))
      assert.ok(
        a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.t + 1 || b.b <= a.t + 1,
        `${label}: components overlap on screen: ${a.id} and ${b.id}`,
      );
}
const addComponent = (p, label) =>
  p.getByRole("button", { name: label, exact: true }).click();

try {
  const owner = await person("owner");
  const editor = await person("editor");
  const viewer = await person("viewer");

  await step(
    "1 two users authenticate (and a third, for the viewer role)",
    async () => {
      await register(owner, "Olivia Owner");
      await register(editor, "Eli Editor");
      await register(viewer, "Vera Viewer");
      for (const w of [owner, editor, viewer])
        assert.match(
          await testid(w.page, "whoami").innerText(),
          /@example\.com/,
        );
    },
  );

  await step(
    "2 owner creates a collaborative project from the example graph",
    async () => {
      const p = owner.page;
      await p.getByLabel("Project name").fill("Shop");
      await p.getByRole("button", { name: "Create project" }).click();
      await synced(p);
      await p.locator('[data-testid^="infra-"]').first().waitFor();
      assert.equal(await testid(p, "role").innerText(), "owner");
      // Layout regression: the studio must fill the viewport (it was once squeezed into the shell's padded page box,
      // which pushed the header out of view and shrank the canvas).
      const box = await p.evaluate(() => {
        const m = document.querySelector("main.graph").getBoundingClientRect();
        return {
          w: m.width,
          h: m.height,
          top: m.top,
          vw: innerWidth,
          vh: innerHeight,
          scroll: document.scrollingElement.scrollHeight,
        };
      });
      assert.ok(
        box.w >= box.vw - 2,
        "studio spans the viewport width: " + JSON.stringify(box),
      );
      assert.ok(
        box.top >= 0 && box.scroll <= box.vh + 1,
        "page does not scroll: " + JSON.stringify(box),
      );
      await shot(owner, "02-owner-opened");
    },
  );

  // Phase 7.5 layout acceptance. xyflow adds a panel's position as plain classes ("bottom left"), which once collided
  // with the app's .left/.right/.top layout classes: the zoom control became sidebar-wide and the minimap picked up
  // padding and a scroll container. Geometry is asserted at several window sizes; every size is also captured.
  await step(
    "2b canvas furniture keeps its proportions and the page does not overflow at each viewport size",
    async () => {
      const p = owner.page;
      try {
        for (const [w, h] of [
          [1440, 900],
          [1280, 720],
          [1024, 768],
          [800, 600],
        ]) {
          await p.setViewportSize({ width: w, height: h });
          const m = await p.evaluate(() => {
            const rect = (sel) => {
              const e = document.querySelector(sel);
              if (!e) return null;
              const r = e.getBoundingClientRect();
              return {
                l: r.left,
                t: r.top,
                w: r.width,
                h: r.height,
                r: r.right,
                b: r.bottom,
                display: getComputedStyle(e).display,
                scrolls:
                  e.scrollWidth > e.clientWidth + 1 ||
                  e.scrollHeight > e.clientHeight + 1,
              };
            };
            return {
              flow: rect(".react-flow"),
              controls: rect(".react-flow__controls"),
              minimap: rect(".react-flow__minimap"),
              overflowX: document.scrollingElement.scrollWidth - innerWidth,
            };
          });
          const at = `at ${w}x${h}: ${JSON.stringify(m)}`;
          assert.ok(m.overflowX <= 1, "page scrolls horizontally " + at);
          assert.ok(
            m.flow && m.controls,
            "canvas and zoom control exist " + at,
          );
          assert.ok(
            m.controls.w <= 48 && m.controls.h <= 120,
            "zoom control is compact " + at,
          );
          assert.ok(
            m.controls.l >= m.flow.l - 1 &&
              m.controls.b <= m.flow.b + 1 &&
              m.controls.t >= m.flow.t - 1,
            "zoom control sits inside the canvas " + at,
          );
          if (m.minimap && m.minimap.display !== "none") {
            assert.ok(
              m.minimap.w <= 190 && m.minimap.h <= 120,
              "minimap keeps its size " + at,
            );
            assert.ok(!m.minimap.scrolls, "minimap has no scrollbars " + at);
            assert.ok(
              m.minimap.r <= m.flow.r + 1 && m.minimap.b <= m.flow.b + 1,
              "minimap sits inside the canvas " + at,
            );
          }
          await shot(owner, `02b-viewport-${w}x${h}`);
        }
      } finally {
        await p.setViewportSize({ width: 1440, height: 900 });
      }
    },
  );

  await step(
    "3 owner grants editor and viewer access through the share dialog",
    async () => {
      const p = owner.page;
      await testid(p, "open-share").click();
      for (const [who, role] of [
        [editor, "editor"],
        [viewer, "viewer"],
      ]) {
        await p.getByLabel("Invite role").selectOption(role);
        await p.getByLabel("Invite by email").fill(who.email);
        await p.getByRole("button", { name: "Add", exact: true }).click();
        await testid(p, "member-" + who.email).waitFor();
      }
      await p.getByRole("button", { name: "Close" }).click();
    },
  );

  await step("4 both users open the same project", async () => {
    await openProject(editor, "Shop");
    await openProject(viewer, "Shop");
    assert.deepEqual(await nodeIds(owner.page), await nodeIds(editor.page));
    assert.equal(await testid(editor.page, "role").innerText(), "editor");
    await shot(editor, "04-editor-opened");
  });

  const before = await nodeIds(owner.page);
  await step(
    "5 both create components concurrently and 7 observe convergence",
    async () => {
      await Promise.all([
        addComponent(owner.page, "Cache"),
        addComponent(editor.page, "Rate limiter"),
      ]);
      await owner.page.waitForFunction(
        (n) =>
          document.querySelectorAll('[data-testid^="infra-"]').length === n,
        before.length + 2,
      );
      await editor.page.waitForFunction(
        (n) =>
          document.querySelectorAll('[data-testid^="infra-"]').length === n,
        before.length + 2,
      );
      assert.deepEqual(await nodeIds(owner.page), await nodeIds(editor.page));
      assert.deepEqual(await nodeIds(viewer.page), await nodeIds(owner.page));
      // Concurrently created components must not hide each other (regression: both were placed at the same slot, so
      // one intercepted pointer events meant for the other). Boxes are compared on every client.
      for (const who of [owner, editor, viewer])
        await assertNoOverlap(who, "step 5");
      await shot(owner, "05-converged");
    },
  );

  await step("6 both modify different component configurations", async () => {
    const apps = await idsOfKind(owner.page, "app");
    assert.ok(apps.length >= 1, "example graph has an application pool");
    await field(owner, apps[0], "slots", 21);
    const cache = (await idsOfKind(owner.page, "cache"))[0];
    assert.ok(cache, "the cache added in step 5 is present");
    await field(editor, cache, "capacity", 777);
    // Each side must come to see the other's field value; both edits are on different fields, so both survive.
    await until(
      async () => (await fieldValue(editor, apps[0], "slots")) === "21",
      "the owner's slots change reaches the editor",
    );
    await until(
      async () => (await fieldValue(owner, cache, "capacity")) === "777",
      "the editor's capacity change reaches the owner",
    );
    assert.equal(await fieldValue(owner, apps[0], "slots"), "21");
    assert.equal(await fieldValue(editor, cache, "capacity"), "777");
  });

  await step(
    "viewer cannot modify: library, inspector and keyboard are inert, and nothing reaches the document",
    async () => {
      const p = viewer.page;
      assert.equal(await testid(p, "role").innerText(), "viewer");
      assert.ok(
        await p
          .getByRole("button", { name: "Cache", exact: true })
          .isDisabled(),
      );
      const count = (await nodeIds(p)).length;
      await p.keyboard.press("Delete");
      assert.equal((await nodeIds(p)).length, count);
      assert.equal((await nodeIds(owner.page)).length, count);
      await shot(viewer, "10-viewer-readonly");
    },
  );

  await step(
    "8 editor disconnects and edits offline, 9 reconnects and the changes merge",
    async () => {
      const e = editor.page;
      await e.route("**/collab-ticket", (r) => r.abort());
      await e.evaluate(() => window.__archflow.drop());
      await e
        .locator('[data-testid="sync-status"][data-status="synced"]')
        .waitFor({ state: "detached" });
      await addComponent(e, "Job queue");
      // The editor's connection is dropped and ticket requests are refused, so the add cannot have left this page.
      const ownerIds = await nodeIds(owner.page);
      const editorIds = await nodeIds(e);
      assert.ok(
        editorIds.length === ownerIds.length + 1,
        "offline add is local only",
      );
      await addComponent(owner.page, "Fan out");
      await shot(editor, "08-editor-offline");
      await e.unroute("**/collab-ticket");
      await synced(e);
      // Both sides hold the editor's offline add and the owner's concurrent add: the same count on both pages.
      for (const page of [owner.page, e])
        await page.waitForFunction(
          (n) =>
            document.querySelectorAll('[data-testid^="infra-"]').length === n,
          editorIds.length + 1,
        );
      assert.deepEqual(await nodeIds(owner.page), await nodeIds(e));
      // Offline and online adds were placed independently; after merging, nothing hides anything.
      for (const who of [owner, editor]) await assertNoOverlap(who, "step 9");
    },
  );

  // Steps 5-9 add components only to exercise concurrent creation, offline merge and placement. None is connected, so
  // the shared graph is (correctly) not runnable: the validator rejects unreachable components, the app shows the
  // reason in an alert and disables Run and Step. Before simulating, the owner removes exactly those components, through
  // the UI, and every client must converge on the original runnable architecture.
  await step(
    "10b the owner removes the unconnected test components; every client converges on a runnable graph",
    async () => {
      const added = (await nodeIds(owner.page)).filter(
        (id) => !before.includes(id),
      );
      assert.ok(added.length >= 3, "the test components are present");
      for (const id of added) {
        await testid(owner.page, "infra-" + id).click();
        await owner.page
          .getByRole("button", { name: "Delete selected" })
          .click();
      }
      for (const who of [owner, editor, viewer])
        await until(
          async () =>
            JSON.stringify(await nodeIds(who.page)) === JSON.stringify(before),
          "the original architecture is restored on every client",
        );
      const alerts = await editor.page.getByRole("alert").allInnerTexts();
      assert.ok(
        !alerts.some((a) => /Unreachable|needs \d/.test(a)),
        "the graph is valid: " + alerts.join(" | "),
      );
    },
  );

  await step(
    "11 editor starts a simulation, 12 another editor changes the architecture, 13 the run stays isolated",
    async () => {
      const e = editor.page;
      const stepButton = e.getByRole("button", { name: "Step", exact: true });
      // Diagnostic instead of a bare timeout: say why Step is disabled (the app states it in its alert).
      assert.equal(
        await stepButton.isEnabled(),
        true,
        "Step is enabled on a valid graph; alerts: " +
          (await e.getByRole("alert").allInnerTexts()).join(" | "),
      );
      await stepButton.click();
      await e
        .getByRole("status")
        .filter({ hasText: "Paused" })
        .first()
        .waitFor();
      const apps = await idsOfKind(owner.page, "app");
      assert.ok(apps.length >= 1, "an application component exists");
      await testid(owner.page, "infra-" + apps[0]).click();
      const input = owner.page
        .getByRole("spinbutton", { name: "slots", exact: true })
        .first();
      await input.fill("33");
      await input.press("Enter");
      await e
        .getByRole("alert")
        .filter({ hasText: "configuration changed" })
        .waitFor();
      await e.getByRole("button", { name: "Resume" }).click();
      await e
        .getByRole("status")
        .filter({ hasText: "Completed" })
        .first()
        .waitFor();
      assert.equal(
        await testid(e, "archive-result").isDisabled(),
        true,
        "a result of an earlier configuration cannot be archived",
      );
      await shot(editor, "13-isolated-run");
    },
  );

  await step(
    "14 a completed experiment is archived (after saving a version)",
    async () => {
      const e = editor.page;
      await e.getByRole("button", { name: "Reset" }).click();
      await e.getByRole("button", { name: "Run", exact: true }).click();
      await e
        .getByRole("status")
        .filter({ hasText: "Completed" })
        .first()
        .waitFor();
      await testid(e, "archive-result").click();
      await testid(e, "note").filter({ hasText: "Archived" }).waitFor();
    },
  );

  await step(
    "15 both users inspect the archive, 20 and it replays to the same fingerprint",
    async () => {
      for (const who of [owner, editor]) {
        await testid(who.page, "open-archives").click();
        // Archive rows only: the toolbar button "Archive result" also starts with "archive-" (data-testid
        // "archive-result"), so a bare prefix selector matches it first. Scope to the drawer and to table rows.
        const row = who.page
          .getByRole("dialog", { name: "Experiment archives" })
          .locator('tr[data-testid^="archive-"]')
          .first();
        await row.waitFor();
        assert.match(await row.innerText(), /client-submitted/);
        // The drawer must hold its table: no horizontal scroll, before and after the verdict text is added.
        const drawerFits = async (when) => {
          const o = await who.page
            .getByRole("dialog", { name: "Experiment archives" })
            .locator(".drawerbody")
            .evaluate((e) => {
              const wide = [...e.querySelectorAll("*")]
                .filter(
                  (n) =>
                    n.getBoundingClientRect().right >
                    e.getBoundingClientRect().right + 1,
                )
                .slice(0, 4)
                .map((n) => ({
                  tag: n.tagName,
                  cls: String(n.className),
                  testid: n.getAttribute("data-testid"),
                  w: Math.round(n.getBoundingClientRect().width),
                  whiteSpace: getComputedStyle(n).whiteSpace,
                }));
              return { sw: e.scrollWidth, cw: e.clientWidth, wide };
            });
          assert.ok(
            o.sw <= o.cw + 1,
            `archive drawer scrolls horizontally ${when}: ${JSON.stringify(o)}`,
          );
        };
        await drawerFits("before replay");
        await row.getByTestId("verify").click();
        await row
          .getByTestId("verdict")
          .filter({ hasText: "reproduced" })
          .waitFor();
        await drawerFits("after replay");
        if (who === owner) await shot(owner, "15-archive-verified");
        await who.page.getByRole("button", { name: "Close" }).click();
      }
    },
  );

  await step(
    "archive shows an earlier-revision indicator once the architecture is saved again",
    async () => {
      // A real architecture change makes the owner's draft differ from the saved head (the button is disabled
      // otherwise), so this saves a genuinely new version.
      const app = (await idsOfKind(owner.page, "app"))[0];
      await field(owner, app, "slots", 22);
      await testid(owner.page, "save-version").click();
      await testid(owner.page, "note")
        .filter({ hasText: "Saved version" })
        .waitFor();
      await testid(owner.page, "open-archives").click();
      await owner.page
        .getByTestId("revision-status")
        .filter({ hasText: "Earlier revision" })
        .waitFor();
      await owner.page.getByRole("button", { name: "Close" }).click();
    },
  );

  await step(
    "18 the collaboration service restarts, 19 clients reconnect and recover the document",
    async () => {
      const ids = await nodeIds(owner.page);
      await stop(collab);
      await owner.page
        .locator('[data-testid="sync-status"][data-status="synced"]')
        .waitFor({ state: "detached" });
      collab = (await startCollab()).p;
      await synced(owner.page);
      await synced(editor.page);
      assert.deepEqual(await nodeIds(owner.page), ids);
      assert.deepEqual(await nodeIds(editor.page), ids);
      await openProject(viewer, "Shop");
      assert.deepEqual(await nodeIds(viewer.page), ids);
      for (const who of [owner, editor, viewer])
        await assertNoOverlap(who, "after restart");
    },
  );

  await step(
    "16 permission is revoked during an active connection, 17 the revoked client loses access",
    async () => {
      await testid(owner.page, "open-share").click();
      await owner.page
        .getByTestId("member-" + editor.email)
        .getByRole("button", { name: "Remove" })
        .click();
      await owner.page
        .getByTestId("member-" + editor.email)
        .waitFor({ state: "detached" });
      await testid(editor.page, "access-lost").waitFor({ timeout: 30000 });
      await shot(editor, "17-revoked");
      // reconnection cannot restore it
      await editor.page.reload();
      await editor.page.goto(WEB + "/?collab&e2e");
      assert.equal(await testid(editor.page, "open-Shop").count(), 0);
    },
  );

  log.verdict = "all steps passed";
} catch (e) {
  log.verdict = "FAILED: " + String(e).slice(0, 300);
  process.exitCode = 1;
} finally {
  log.finishedAt = new Date().toISOString();
  writeFileSync(out + "log.json", JSON.stringify(log, null, 2) + "\n");
  await browser.close().catch(() => undefined);
  await web.close?.();
  for (const c of children) c.kill("SIGTERM");
  setTimeout(() => process.exit(process.exitCode ?? 0), 500);
}
