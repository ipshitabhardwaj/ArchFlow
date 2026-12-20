import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

// Static contract between the browser scripts and the production component structure. The real browser run happens on
// Windows; this catches the stale or ambiguous selectors that a redesign can introduce before that run is requested.
const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
  );
const src = walk("apps/web/src")
  .filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f))
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");
const scripts = readdirSync("scripts")
  .filter((f) => /-browser\.mjs$/.test(f))
  .map((f) => [f, readFileSync(join("scripts", f), "utf8")] as const);

const literalIds = [...src.matchAll(/data-testid="([\w-]+)"/g)].map(
  (m) => m[1]!,
);
const prefixIds = [...src.matchAll(/data-testid=\{"([\w-]+)"\s*\+/g)].map(
  (m) => m[1]!,
);
const known = (id: string) =>
  literalIds.includes(id) || prefixIds.some((p) => id.startsWith(p));

describe("browser scripts versus production components", () => {
  test("every test id a script uses exists in the application", () => {
    const missing: string[] = [];
    for (const [f, text] of scripts)
      for (const m of text.matchAll(
        /(?:getByTestId|testid)\([^"'`)]*["']([\w-]+)["']/g,
      )) {
        const id = m[1]!;
        // ids composed at run time ("member-" + email) end with a dash: they must match a prefix family
        if (!known(id)) missing.push(f + " " + id);
      }
    expect(missing).toEqual([]);
  });
  test("a prefix selector never matches a fixed test id unless it is scoped to a tag or excludes it", () => {
    const ambiguous: string[] = [];
    for (const [f, text] of scripts)
      for (const m of text.matchAll(
        /(\w*)\[data-testid\^="([\w-]+)"\]([^'"`]*)/g,
      )) {
        const [, tag, prefix, rest] = m;
        const hit = literalIds.filter((l) => l.startsWith(prefix!));
        if (hit.length && !tag && !/:not\(/.test(rest!))
          ambiguous.push(
            `${f} [data-testid^="${prefix}"] also matches ${hit.join(", ")}`,
          );
      }
    expect(ambiguous).toEqual([]);
  });
  test("the archive row selector targets rows in the archives drawer, which discloses client-submitted provenance", () => {
    const suite = scripts.find(([f]) => f === "collab-browser.mjs")![1];
    expect(suite).toMatch(
      /Experiment archives[\s\S]{0,120}tr\[data-testid\^="archive-"\]/,
    );
    // the disclosure the suite asserts is rendered in every archive row, next to the replay verdict
    expect(src).toMatch(/client-submitted · manifest/);
    expect(src).toMatch(/data-testid="verdict"/);
    // and the drawer is a labelled dialog with a Close button
    expect(src).toMatch(/role="dialog"\s+aria-label=\{title\}/);
    expect(src).toMatch(/Close\s*<\/button>/);
  });
  test("the toolbar archive button is the only element with the archive-result id", () => {
    expect(literalIds.filter((l) => l === "archive-result")).toHaveLength(1);
  });
  test("every literal button, label and combobox name a script uses is present in the application", () => {
    const uiText = src + readFileSync("apps/web/src/ui.tsx", "utf8");
    const missing: string[] = [];
    for (const [f, text] of scripts)
      for (const m of text.matchAll(
        /getBy(?:Role\("(?:button|combobox|spinbutton)",\s*\{\s*name:\s*"([^"]+)"|Label\("([^"]+)")/g,
      )) {
        const name = m[1] ?? m[2]!;
        // accessible names composed from a port name at run time, e.g. title={"Connect " + p}
        const composed =
          /^Connect (next|backend|origin|job|branch|read|write)$/.test(name) &&
          uiText.includes('"Connect " + p');
        if (!uiText.includes(name) && !composed) missing.push(f + " " + name);
      }
    expect(missing).toEqual([]);
  });
});
