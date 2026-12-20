import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

// Regression: ".shell main" (page layout for sign-in and project list) once also matched the studio's own
// <main class="graph"> inside the collaborative workbench, squeezing it into a padded 1040 px column taller than the
// viewport; ".shell header/input/table/small" restyled the studio's controls too. Found by the Windows browser run
// (step 6 could not click a component). The end-to-end check is scripts/collab-browser.mjs step 2.
const unguarded = (css: string) =>
  [...css.matchAll(/([^{}]+)\{/g)]
    .flatMap((m) => m[1]!.split(",").map((p) => p.trim()))
    .filter(
      (p) => /^\.shell\s+[a-z]/.test(p) && !/:not\(\.graph( \*)?\)/.test(p),
    );

describe("collaboration shell CSS", () => {
  test("page styles never apply inside the studio's main.graph", () => {
    expect(unguarded(readFileSync("apps/web/src/studio.css", "utf8"))).toEqual(
      [],
    );
  });
  test("the guard does detect the original defect", () => {
    expect(unguarded(".shell main {\n padding: 24px;\n}")).toEqual([
      ".shell main",
    ]);
    expect(unguarded(".shell header {\n padding: 1px;\n}")).toEqual([
      ".shell header",
    ]);
  });
});
