import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const dir = "apps/web/src";
const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
  );
const files = walk(dir).filter((f) => !/\.test\.tsx?$/.test(f));
const tokens = readFileSync(join(dir, "tokens.css"), "utf8");
const block = (sel: string) => {
  const m = new RegExp(
    sel.replace(/[[\]"]/g, "\\$&") + "\\s*\\{([^}]*)\\}",
  ).exec(tokens);
  return new Set(
    [...(m?.[1] ?? "").matchAll(/(--[\w-]+)\s*:/g)].map((x) => x[1]),
  );
};

describe("design tokens", () => {
  const dark = block(':root[data-theme="dark"]');
  const light = block(':root[data-theme="light"]');
  test("both themes define exactly the same colour tokens", () => {
    expect([...dark].sort()).toEqual([...light].sort());
    expect(dark.size).toBeGreaterThan(20);
  });
  test("every var(--token) the application uses is defined (tokens, or declared next to its use)", () => {
    const shared = new Set([
      ...[...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]),
      // custom properties set from components (inline style objects)
      ...files
        .filter((f) => f.endsWith(".tsx"))
        .flatMap((f) =>
          [...readFileSync(f, "utf8").matchAll(/"(--[\w-]+)":/g)].map(
            (m) => m[1],
          ),
        ),
    ]);
    const bad: string[] = [];
    for (const f of files.filter((f) => /\.(css|tsx)$/.test(f))) {
      const text = readFileSync(f, "utf8");
      const local = new Set(
        [...text.matchAll(/(--[\w-]+)"?\s*:/g)].map((m) => m[1]),
      );
      for (const m of text.matchAll(/var\((--[\w-]+)/g))
        if (
          !shared.has(m[1]!) &&
          !local.has(m[1]!) &&
          !m[1]!.startsWith("--xy-")
        )
          bad.push(f + " " + m[1]);
    }
    expect(bad).toEqual([]);
  });
  test("no hard-coded hex colours remain in application styles or inline styles", () => {
    const offenders: string[] = [];
    for (const f of files.filter(
      (f) => /\.(css|tsx)$/.test(f) && !f.endsWith("tokens.css"),
    ))
      for (const m of readFileSync(f, "utf8").matchAll(
        /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])/g,
      ))
        offenders.push(f + " " + m[0]);
    expect(offenders).toEqual([]);
  });
});

describe("theme contrast (WCAG 2.x relative luminance)", () => {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x! + 0.05) / (y! + 0.05);
  };
  const value = (sel: string, name: string) => {
    const m = new RegExp(
      sel.replace(/[[\]"]/g, "\\$&") +
        "\\s*\\{[^}]*?" +
        name +
        "\\s*:\\s*(#[0-9a-fA-F]{6})",
    ).exec(tokens);
    return m![1]!;
  };
  for (const theme of ["dark", "light"]) {
    const sel = `:root[data-theme="${theme}"]`;
    const surfaces = [
      "--bg",
      "--canvas",
      "--chrome",
      "--panel",
      "--raised",
      "--field",
    ];
    for (const [fg, min] of [
      ["--text", 7],
      ["--muted", 4.5],
      ["--dim", 4.5],
      ["--accent", 4.5],
      ["--warn", 4.5],
      ["--bad", 4.5],
      ["--info", 4.5],
    ] as const)
      test(`${theme}: ${fg} reaches ${min}:1 on every surface`, () => {
        for (const s of surfaces)
          expect(
            ratio(value(sel, fg), value(sel, s)),
            `${fg} on ${s}`,
          ).toBeGreaterThanOrEqual(min);
      });
  }
});

describe("layout regressions", () => {
  const css = files
    .filter((f) => f.endsWith(".css"))
    .map((f) => [f, readFileSync(f, "utf8")] as const);
  test("no stylesheet pins the minimap or controls with !important", () => {
    for (const [f, text] of css)
      expect(
        /react-flow__(minimap|controls)[^{]*\{[^}]*!important/.test(text),
        f,
      ).toBe(false);
  });
  test("the workspace body is a grid with a flexible stage between bounded side panels", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(
      /\.ws-body\s*\{[^}]*grid-template-columns:[^;]*minmax\(0,\s*1fr\)/,
    );
    expect(r).toMatch(/min\(var\(--ws-l\),\s*26vw\)/);
  });
  test("saved placement does not depend on node CSS size", () => {
    const placement = readFileSync("packages/collab/src/placement.ts", "utf8");
    expect(placement).toMatch(/BOX_W/);
  });
});
