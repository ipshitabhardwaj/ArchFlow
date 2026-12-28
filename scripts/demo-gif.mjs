// Records the README demo animation (docs/assets/demo.gif): the distributed studio in the dark theme, idle, then a run,
// then the Stations and Trace tabs of the results dock. It drives the real production build in Chrome, takes PNG
// screenshots and encodes them to a GIF in JavaScript, so no ffmpeg is needed.
//
//   pnpm build
//   node scripts/demo-gif.mjs
//
// Requires Google Chrome (playwright channel "chrome") and a free port 4182. Local mode only: no backend needed.
// The browser part is not executed in the authoring sandbox (no browser); review the GIF before committing it.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { PNG } from "pngjs";
import { createRequire } from "node:module";

// gifenc is CommonJS; loading it through require gives the same API under Node and under Vitest.
const { GIFEncoder, quantize, applyPalette } = createRequire(import.meta.url)(
  "gifenc",
);

const OUT = "docs/assets/demo.gif";
const MAX_BYTES = 9 * 1024 * 1024;
const SIZE = { width: 1440, height: 900 };

/** Encode PNG buffers with per-frame delays (ms) into one looping GIF. */
export function encodeGif(frames) {
  const gif = GIFEncoder();
  for (const { png, delay } of frames) {
    const { width, height, data } = PNG.sync.read(png);
    const palette = quantize(data, 128);
    gif.writeFrame(applyPalette(data, palette), width, height, {
      palette,
      delay,
    });
  }
  gif.finish();
  return Buffer.from(gif.bytes());
}

if (process.argv[1]?.endsWith("demo-gif.mjs")) {
  const { serve } = await import("../apps/web/serve.mjs");
  const web = await serve(true);
  const browser = await chromium.launch({ channel: "chrome" });
  const frames = [];
  try {
    const context = await browser.newContext({
      viewport: SIZE,
      deviceScaleFactor: 1,
      colorScheme: "dark",
    });
    await context.addInitScript(() => {
      try {
        localStorage.setItem("archflow.theme", "dark");
      } catch {
        /* ignore */
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(web.url + "/?distributed");
    await page.locator(".react-flow").waitFor();
    await page.locator('[data-testid^="infra-"]').first().waitFor();
    // Wait until the canvas viewport has stopped moving (ten identical frames).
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
    await page.mouse.move(0, 0);
    const shot = async (delay) =>
      frames.push({ png: await page.screenshot({ caret: "hide" }), delay });

    await shot(1800); // idle studio
    await page.getByRole("button", { name: "Run", exact: true }).click();
    let last = Date.now();
    for (let i = 0; i < 12; i++) {
      // frames while the run is in progress, delay = real time between shots
      const done = await page
        .getByText("Completed", { exact: false })
        .first()
        .isVisible();
      const now = Date.now();
      await shot(Math.min(Math.max(now - last, 60), 400));
      last = now;
      if (done) break;
    }
    await page.getByText("Completed", { exact: false }).first().waitFor();
    await page.mouse.move(0, 0);
    await shot(3000); // overview results
    for (const tab of ["Stations", "Trace", "Overview"]) {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await page.mouse.move(0, 0);
      await shot(2200);
    }
    await context.close();
    if (errors.length) throw new Error("page errors: " + errors.join(" | "));
  } finally {
    await browser.close();
    await web.close?.();
  }
  const bytes = encodeGif(frames);
  if (bytes.length > MAX_BYTES)
    throw new Error(
      `GIF is ${(bytes.length / 1048576).toFixed(1)} MB, over the 9 MB limit; reduce SIZE or frames`,
    );
  mkdirSync("docs/assets", { recursive: true });
  writeFileSync(OUT, bytes);
  console.log(
    `wrote ${OUT}: ${frames.length} frames, ${(bytes.length / 1048576).toFixed(2)} MB`,
  );
  process.exit(0);
}
