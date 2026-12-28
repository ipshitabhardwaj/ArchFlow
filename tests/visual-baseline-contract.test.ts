import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

// scripts/visual-baseline.mjs needs Chrome and cannot run in the unit-test environment. These checks pin the contract it
// relies on, so a renamed storage key, test id or button label fails here instead of on the next Windows run.
const script = readFileSync("scripts/visual-baseline.mjs", "utf8");
const theme = readFileSync("apps/web/src/theme.ts", "utf8");
const studio = readFileSync("apps/web/src/GraphStudio.tsx", "utf8");
const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
  scripts: Record<string, string>;
};

describe("visual baseline script contract", () => {
  test("uses the app's real theme storage key and the data-theme attribute", () => {
    const key = /const KEY = "([^"]+)"/.exec(theme)![1]!;
    expect(script).toContain(`localStorage.setItem("${key}"`);
    expect(script).toContain("dataset.theme");
  });

  test("drives selectors that exist in the studio", () => {
    expect(script).toContain('name: "Run", exact: true');
    expect(studio).toMatch(/\{phase === "Paused" \? "Resume" : "Run"\}/);
    expect(script).toContain('"Completed"');
    expect(studio).toContain('"Completed"');
    expect(script).toContain('[data-testid^="infra-"]');
  });

  test("covers three window sizes at 100% and one at 125%, in both themes, idle and after a run", () => {
    const sizes = [
      ...script.matchAll(/\{ w: (\d+), h: (\d+), scale: ([\d.]+) \}/g),
    ];
    expect(sizes.map((m) => `${m[1]}x${m[2]}@${m[3]}`)).toEqual([
      "1440x900@1",
      "1024x768@1",
      "800x600@1",
      "1280x720@1.25",
    ]);
    expect(script).toContain('const themes = ["dark", "light"]');
    expect(script).toContain('const views = ["idle", "run"]');
  });

  test("fails on a missing baseline, writes baselines only with --update, and is wired into package.json", () => {
    expect(script).toContain('process.argv.includes("--update")');
    expect(script).toContain("no baseline (run with --update");
    expect(script).toMatch(/process\.exit\(1\)/);
    expect(pkg.scripts["test:visual"]).toBe("node scripts/visual-baseline.mjs");
  });

  test("keeps the tolerance small enough to catch a moved element", () => {
    const ratio = Number(/const MAX_RATIO = ([\d.]+)/.exec(script)![1]);
    const channel = Number(/const CHANNEL = (\d+)/.exec(script)![1]);
    expect(ratio).toBeLessThanOrEqual(0.005);
    expect(channel).toBeLessThanOrEqual(32);
  });

  test("waits for the canvas viewport to settle before capturing", () => {
    expect(script).toContain(".react-flow__viewport");
    expect(script).toContain("canvas viewport never settled");
  });
});
