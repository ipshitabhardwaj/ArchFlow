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
  test("xyflow panels (which carry bare left/right/top/bottom classes) are shielded from the app's layout classes", () => {
    const all = css.map(([, t]) => t).join("\n");
    // The collision exists while any stylesheet styles a bare .left/.right/.top class...
    const collides = /(^|[\s,}])\.(left|right|top)\s*[{,]/m.test(all);
    expect(collides).toBe(true);
    // ...so the guard must reset what those rules set, in the last stylesheet, and size the furniture explicitly.
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    const guard =
      /\.react-flow__panel\.left,\s*\.react-flow__panel\.right,\s*\.react-flow__panel\.top,\s*\.react-flow__panel\.bottom\s*\{([^}]*)\}/.exec(
        r,
      );
    expect(guard, "panel guard block").not.toBeNull();
    for (const prop of [
      "width: auto",
      "height: auto",
      "padding: 0",
      "overflow: visible",
    ])
      expect(guard![1]).toContain(prop);
    expect(r).toMatch(/\.react-flow__panel\.bottom\s*\{\s*top:\s*auto/);
    expect(r).toMatch(
      /\.react-flow__panel\.react-flow__controls\s*\{[^}]*width:\s*max-content/,
    );
    expect(r).toMatch(
      /\.react-flow__panel\.react-flow__minimap\s*\{[^}]*width:\s*168px[^}]*height:\s*104px/,
    );
  });
  test("the archive drawer cannot be widened by its table", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(
      /\.drawerbody\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/,
    );
    expect(r).toMatch(/\.drawer table\.ledger td,[^{]*\{\s*max-width:\s*none/);
    const shell = readFileSync(join(dir, "collab/Shell.tsx"), "utf8");
    expect(shell).toMatch(
      /title="Experiment archives" onClose=\{onClose\} wide/,
    );
  });

  test("presence labels use theme tokens, not the translucent accent, for text", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    const rule = r.match(/\.cursors \.cursor span\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/color:\s*var\(--text\)/);
    expect(rule![1]).toMatch(/background:\s*var\(--raised\)/);
  });

  test("the access-ended screen is a styled card and keeps its test id and role", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(/main\.accessEnded\s*\{/);
    const shell = readFileSync(join(dir, "collab/Shell.tsx"), "utf8");
    expect(shell).toMatch(/role="alert"\s+data-testid="access-lost"/);
  });

  test("the minimap cannot scroll and its svg fits the bordered box", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(
      /\.react-flow \.react-flow__panel\.react-flow__minimap\s*\{\s*overflow:\s*hidden/,
    );
    expect(r).toMatch(
      /\.react-flow__minimap > svg\s*\{[^}]*width:\s*100%[^}]*height:\s*100%/,
    );
  });

  test("input unit suffixes never wrap", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(/\n\.entry small\s*\{[^}]*white-space:\s*nowrap/);
  });

  test("the archive ledger is fixed-layout so a verdict cannot widen the drawer", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(
      /\.drawer table\.ledger\s*\{[^}]*table-layout:\s*fixed[^}]*width:\s*100%/,
    );
    expect(r).toMatch(
      /\.drawer table\.ledger td,\s*\.drawer table\.ledger small\s*\{[^}]*white-space:\s*normal[^}]*overflow-wrap:\s*anywhere/,
    );
  });

  test("the revision badge never splits across lines and the cursor label sits clear of the pointer", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(
      /\.drawer table\.ledger \.revision\s*\{[^}]*white-space:\s*nowrap/,
    );
    expect(r).toMatch(
      /\.cursors \.cursor span\s*\{[^}]*margin-top:\s*26px[^}]*pointer-events:\s*none/,
    );
  });

  test("the top bar's example picker shrinks instead of painting under Undo and Redo", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(
      /main\.ws > \.top fieldset,\s*main\.ws > \.top \.pick\s*\{[^}]*min-width:\s*0/,
    );
    expect(r).toMatch(
      /main\.ws > \.top \.pick select\s*\{[^}]*width:\s*100%[^}]*text-overflow:\s*ellipsis/,
    );
  });

  test("the minimap is really hidden on narrow or short windows (specificity matches the later show rule)", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(
      /@media \(max-width: 900px\), \(max-height: 640px\) \{\s*\.react-flow \.react-flow__panel\.react-flow__minimap\s*\{\s*display:\s*none/,
    );
  });

  test("narrow windows keep the example picker readable", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(
      /@media \(max-width: 900px\) \{\s*main\.ws > \.top \{[^}]*\}[\s\S]*?main\.ws > \.top \.pick select\s*\{\s*min-width:\s*92px/,
    );
  });

  test("a long status hint ellipsizes and the counts stay visible", () => {
    const r = css.find(([f]) => f.endsWith("redesign.css"))![1];
    expect(r).toMatch(/\.statusbar \.sp\s*\{[^}]*flex:\s*none/);
    expect(r).toMatch(
      /\.statusbar > span:not\(\.sp\)\s*\{[^}]*text-overflow:\s*ellipsis/,
    );
  });
});
