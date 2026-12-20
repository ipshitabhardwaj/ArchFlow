import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { CATEGORIES, Glyph, Meter, Pips, Split, type InfraKind } from "./infra";
import { Brand } from "./shell";
import { Workspace } from "./workspace";
import { LatencyBars, Outcomes, Timeline, UtilBars } from "./observe";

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

describe("observability components", () => {
  test("a missing measurement renders as a dash and an empty bar, never zero", () => {
    const h = renderToStaticMarkup(
      <LatencyBars
        rows={[
          { k: "P95", v: null },
          { k: "P50", v: 4 },
        ]}
      />,
    );
    expect(h).toContain("—");
    expect(h).toContain('style="width:0"');
    expect(h).toContain("width:100%");
  });
  test("utilization is clamped to the 0-100 scale and flags saturation", () => {
    const h = renderToStaticMarkup(
      <UtilBars
        rows={[
          { id: "a", label: "a", value: 1.4 },
          { id: "b", label: "b", value: 0.5 },
        ]}
      />,
    );
    expect(h).toContain('aria-valuenow="100"');
    expect(h).toContain("util hot");
    expect(h).toContain('aria-valuenow="50"');
  });
  test("outcomes never claim more than the total and report the unresolved remainder", () => {
    const h = renderToStaticMarkup(
      <Outcomes
        total={10}
        parts={[
          { k: "ok", v: 6, tone: "ok" },
          { k: "bad", v: 1, tone: "bad" },
        ]}
      />,
    );
    expect(h).toContain("unresolved");
    expect(h).toContain("width:60%");
  });
  test("the timeline places each recorded event at its recorded time only", () => {
    const h = renderToStaticMarkup(
      <Timeline
        marks={[
          { row: "web", at: 10, label: "enter" },
          { row: "db", at: 30, label: "done" },
        ]}
      />,
    );
    expect(h).toContain("left:0%");
    expect(h).toContain("left:100%");
    expect(renderToStaticMarkup(<Timeline marks={[]} />)).toBe("");
  });
});

describe("workspace shell", () => {
  const html = renderToStaticMarkup(
    <Workspace
      id="t"
      header={<b>h</b>}
      toolbar={<b>t</b>}
      explorer={<b>e</b>}
      inspector={<b>i</b>}
      dock={<b>d</b>}
      status={<b>s</b>}
    >
      <b>stage</b>
    </Workspace>,
  );
  test("renders every region on explicit tracks, in order", () => {
    const order = [
      "top row",
      "commands row",
      "ws-explorer",
      "ws-stage",
      "ws-inspector",
      "ws-dock",
      "statusbar",
    ].map((c) => html.indexOf(c));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  test("each splitter is keyboard-focusable and exposes its range", () => {
    const seps = html.match(/role="separator"[^>]*>/g) ?? [];
    expect(seps).toHaveLength(3);
    for (const s of seps) {
      expect(s).toContain('tabindex="0"');
      expect(s).toContain("aria-valuemin");
      expect(s).toContain("aria-valuenow");
    }
  });
  test("a collapsed panel leaves no splitter and no content behind", () => {
    const h = renderToStaticMarkup(
      <Workspace
        id="t2"
        header={null}
        explorer={<b>e</b>}
        inspector={<b>i</b>}
        explorerOpen={false}
        inspectorOpen={false}
      >
        <b>stage</b>
      </Workspace>,
    );
    expect(h).not.toContain("separator");
    expect(h).not.toContain("ws-explorer");
    expect(h).not.toContain("ws-inspector");
  });
});
