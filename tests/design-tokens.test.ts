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
