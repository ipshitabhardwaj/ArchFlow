import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { CATEGORIES, Glyph, Meter, Pips, Split, type InfraKind } from "./infra";
import { Brand } from "./shell";

describe("infrastructure components", () => {
  const kinds = CATEGORIES.flatMap((c) => c.kinds);
  test("every kind is in exactly one library category and has a drawn glyph", () => {
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kinds).toHaveLength(12);
    for (const k of kinds)
      expect(renderToStaticMarkup(<Glyph kind={k as InfraKind} />)).toContain(
        "<svg",
      );
  });
  test("a meter states its measured value and never draws a value of zero as filled", () => {
    const h = renderToStaticMarkup(<Meter value={0.5} label="x" />);
    expect(h).toContain('aria-valuenow="50"');
    expect((h.match(/class="on"/g) ?? []).length).toBe(8);
    expect(renderToStaticMarkup(<Meter value={0} label="x" />)).not.toContain(
      'class="on"',
    );
    expect(renderToStaticMarkup(<Meter value={5} label="x" />)).toContain(
      'aria-valuenow="100"',
    );
  });
  test("slot pips are capped and report the true count", () => {
    const h = renderToStaticMarkup(<Pips total={40} busy={3} />);
    expect((h.match(/<i/g) ?? []).length).toBe(12);
    expect(h).toContain("3 of 40 slots busy");
    expect(h).toContain("+28");
  });
  test("a routing split draws only routes that carried traffic, and nothing without any", () => {
    expect(renderToStaticMarkup(<Split routes={{}} />)).toBe("");
    const h = renderToStaticMarkup(
      <Split routes={{ east: 250, west: 250, none: 0 }} />,
    );
    expect((h.match(/<i/g) ?? []).length).toBe(2);
  });
  test("the wordmark is original text and vector, not an image or a letter tile", () => {
    const h = renderToStaticMarkup(<Brand />);
    expect(h).toContain("arch");
    expect(h).toContain("flow");
    expect(h).not.toContain("<img");
  });
});
