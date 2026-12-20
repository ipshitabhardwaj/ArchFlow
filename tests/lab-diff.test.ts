import { describe, expect, test } from "vitest";
import { diff } from "../apps/web/src/lab/diff.js";

describe("experiment configuration diff", () => {
  const a = {
    nodes: [
      { id: "web", kind: "app", slots: 4 },
      { id: "db", kind: "sql", slots: 8 },
    ],
    edges: [{ from: "web", to: "db", port: "call" }],
    seed: 1,
  };
  test("identical configurations have no differences", () => {
    expect(diff(a, structuredClone(a))).toEqual([]);
  });
  test("a changed parameter is reported once, at its own path", () => {
    const b = structuredClone(a);
    b.nodes[0]!.slots = 16;
    expect(diff(a, b)).toEqual([
      { path: "nodes.web.slots", from: "4", to: "16", kind: "changed" },
    ]);
  });
  test("reordering components does not look like a change; adding and removing do", () => {
    const b = { ...structuredClone(a), nodes: [...a.nodes].reverse() };
    expect(diff(a, b)).toEqual([]);
    const c = {
      ...a,
      nodes: [...a.nodes, { id: "cache", kind: "cache", slots: 0 }],
      edges: [],
    };
    const d = diff(a, c);
    expect(d.filter((x) => x.kind === "added").map((x) => x.path)).toContain(
      "nodes.cache.kind",
    );
    expect(d.filter((x) => x.kind === "removed").map((x) => x.path)).toContain(
      "edges.web→db:call.port",
    );
  });
});
