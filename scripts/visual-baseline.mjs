// Visual-regression check for the distributed studio (no backend needed). It captures the idle studio and a finished
// run at several window sizes, in both themes, and once at 125% display scale, then compares each capture with a
// committed baseline in docs/visual-baselines/. The comparison runs inside the browser (canvas), so there is no image
// library to install.
//
//   pnpm build
//   node scripts/visual-baseline.mjs --update     # first run, or after an intended visual change: writes the baselines
//   node scripts/visual-baseline.mjs              # compares; exits 1 on any difference or missing baseline
//
// Requires Google Chrome (playwright channel "chrome") and a free port 4182. Baselines are only comparable on the
// machine class that produced them (font rasterisation differs between operating systems), so regenerate them
// with --update when moving to another one. Review the images before committing them.
// Not executed in the authoring sandbox (no browser available). See docs/collab/verification.md.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { chromium } from "playwright-core";

const UPDATE = process.argv.includes("--update");
const baselines = "docs/visual-baselines/";
const actualDir = "scratch/visual-actual/";
const diffDir = "scratch/visual-diff/";
for (const d of [baselines, actualDir, diffDir])
  mkdirSync(d, { recursive: true });

// A pixel counts as different when any channel moves by more than CHANNEL; a capture fails when more than
// MAX_RATIO of its pixels differ. Anti-aliasing noise stays far below this; a moved or resized element does not.
const CHANNEL = 24;
const MAX_RATIO = 0.002;

const sizes = [
  { w: 1440, h: 900, scale: 1 },
  { w: 1024, h: 768, scale: 1 },
  { w: 800, h: 600, scale: 1 },
  { w: 1280, h: 720, scale: 1.25 },
];
const themes = ["dark", "light"];
const views = ["idle", "run"];

const { serve } = await import("../apps/web/serve.mjs");
const web = await serve(true);
const browser = await chromium.launch({ channel: "chrome" });
const problems = [];
const errors = [];

async function capture(size, theme, view) {
  const context = await browser.newContext({
    viewport: { width: size.w, height: size.h },
    deviceScaleFactor: size.scale,
    reducedMotion: "reduce",
    colorScheme: theme,
  });
  await context.addInitScript((t) => {
    try {
      localStorage.setItem("archflow.theme", t);
    } catch {
      /* ignore */
    }
  }, theme);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(web.url + "/?distributed");
  await page.locator(".react-flow").waitFor();
  await page.locator('[data-testid^="infra-"]').first().waitFor();
  const applied = await page.evaluate(
    () => document.documentElement.dataset.theme,
  );
  const tag = `${size.w}x${size.h}@${size.scale} ${theme} ${view}`;
  if (applied !== theme)
    problems.push(`${tag}: theme was not applied (got ${applied})`);
  if (view === "run") {
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await page.getByText("Completed", { exact: false }).first().waitFor();
  }
  // Wait until the canvas viewport has stopped moving (fit and resize animations finished): ten identical frames.
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const t = () =>
          document.querySelector(".react-flow__viewport")?.style.transform ??
          "";
        let last = t();
        let same = 0;
        const deadline = performance.now() + 8000;
        const tick = () => {
          const now = t();
          same = now === last ? same + 1 : 0;
          last = now;
          if (same >= 10) resolve(undefined);
          else if (performance.now() > deadline)
            reject(new Error("canvas viewport never settled"));
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  // Structural check that needs no baseline.
  const overflowX = await page.evaluate(
    () => document.scrollingElement.scrollWidth - innerWidth,
  );
  if (overflowX > 1)
    problems.push(`${tag}: page scrolls horizontally by ${overflowX}px`);
  await page.mouse.move(0, 0);
  const png = await page.screenshot({ animations: "disabled", caret: "hide" });
  await context.close();
  return { png, tag };
}

const compareContext = await browser.newContext();
const comparer = await compareContext.newPage();
await comparer.goto("about:blank");
async function compare(baselinePng, actualPng) {
  return comparer.evaluate(
    async ({ a, b, channel }) => {
      const load = (b64) =>
        new Promise((res, rej) => {
          const i = new Image();
          i.onload = () => res(i);
          i.onerror = () => rej(new Error("image did not decode"));
          i.src = "data:image/png;base64," + b64;
        });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      if (ia.width !== ib.width || ia.height !== ib.height)
        return { sizeMismatch: [ia.width, ia.height, ib.width, ib.height] };
      const draw = (im) => {
        const c = document.createElement("canvas");
        c.width = im.width;
        c.height = im.height;
        const x = c.getContext("2d");
        x.drawImage(im, 0, 0);
        return x.getImageData(0, 0, c.width, c.height);
      };
      const da = draw(ia);
      const db = draw(ib);
      const out = new ImageData(da.width, da.height);
      let diff = 0;
      for (let i = 0; i < da.data.length; i += 4) {
        const d = Math.max(
          Math.abs(da.data[i] - db.data[i]),
          Math.abs(da.data[i + 1] - db.data[i + 1]),
          Math.abs(da.data[i + 2] - db.data[i + 2]),
        );
        if (d > channel) {
          diff++;
          out.data.set([255, 0, 80, 255], i);
        } else
          out.data.set([db.data[i], db.data[i + 1], db.data[i + 2], 70], i);
      }
      const c = document.createElement("canvas");
      c.width = da.width;
      c.height = da.height;
      c.getContext("2d").putImageData(out, 0, 0);
      return {
        ratio: diff / (da.width * da.height),
        diffPng: c.toDataURL("image/png").split(",")[1],
      };
    },
    {
      a: baselinePng.toString("base64"),
      b: actualPng.toString("base64"),
      channel: CHANNEL,
    },
  );
}

let checked = 0;
let written = 0;
try {
  for (const size of sizes)
    for (const theme of themes)
      for (const view of views) {
        const { png, tag } = await capture(size, theme, view);
        const name = `${size.w}x${size.h}@${size.scale}-${theme}-${view}.png`;
        writeFileSync(actualDir + name, png);
        if (UPDATE) {
          writeFileSync(baselines + name, png);
          written++;
          console.log("wrote", baselines + name);
          continue;
        }
        if (!existsSync(baselines + name)) {
          problems.push(`${tag}: no baseline (run with --update, then review)`);
          continue;
        }
        const r = await compare(readFileSync(baselines + name), png);
        checked++;
        if (r.sizeMismatch) {
          problems.push(
            `${tag}: image size changed ${r.sizeMismatch.slice(0, 2).join("x")} -> ${r.sizeMismatch.slice(2).join("x")}`,
          );
        } else if (r.ratio > MAX_RATIO) {
          writeFileSync(diffDir + name, Buffer.from(r.diffPng, "base64"));
          problems.push(
            `${tag}: ${(r.ratio * 100).toFixed(3)}% of pixels differ (limit ${MAX_RATIO * 100}%); see ${diffDir + name}`,
          );
        } else
          console.log("ok  ", tag, (r.ratio * 100).toFixed(3) + "% differ");
      }
} finally {
  await browser.close();
  await web.close();
}
if (errors.length) problems.push("page errors: " + errors.join(" | "));
if (UPDATE) {
  console.log(
    `\n${written} baselines written to ${baselines}. Review them, then commit.`,
  );
  if (problems.length) {
    console.error(
      "\nProblems found while capturing:\n- " + problems.join("\n- "),
    );
    process.exit(1);
  }
} else {
  console.log(`\n${checked} captures compared.`);
  if (problems.length) {
    console.error("\nFAILED:\n- " + problems.join("\n- "));
    process.exit(1);
  }
  console.log("visual baselines match");
}
