import { describe, expect, test } from "vitest";
import { scenario } from "@archflow/contracts";
import {
  BOX_H,
  BOX_W,
  Y,
  applyToYjs,
  createDoc,
  fromYjs,
  placeNew,
  seedUpdate,
  separateCoincident,
  type EditorDoc,
  type Obj,
  type Pos,
} from "@archflow/collab";

// The component kinds and ids the Windows browser run created concurrently ("Cache" by one editor, "Rate limiter" by
// another) on the example graph.
const base = () => {
  const m = JSON.parse(JSON.stringify(scenario(1))) as Obj;
  const layout = (m["nodes"] as Obj[]).map((n, i) => ({
    id: n["id"] as string,
    x: i * 276,
    y: 0,
  }));
  return { m, layout };
};
const replica = () => {
  const d = createDoc();
  const { m, layout } = base();
  Y.applyUpdate(d, seedUpdate(2, m, { layout }, "t"));
  return d;
};
const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), "remote");
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)), "remote");
};
const overlap = (a: Pos, b: Pos) =>
  Math.abs(a.x - b.x) < BOX_W && Math.abs(a.y - b.y) < BOX_H;
const anyOverlap = (l: Pos[]) =>
  l.some((a, i) => l.slice(i + 1).some((b) => overlap(a, b)));

/** What `add()` did before this fix: right of everything, row 0, computed from local state only. */
const legacy = (l: Pos[]) => ({
  x: Math.max(-276, ...l.map((p) => p.x)) + 276,
  y: 0,
});

function addComponent(d: Y.Doc, node: Obj, pos: { x: number; y: number }) {
  const e = structuredClone(fromYjs(d)!) as EditorDoc;
  (e.model["nodes"] as Obj[]).push(node);
  e.layout.push({ id: node["id"] as string, ...pos });
  applyToYjs(d, e);
}

describe("component placement", () => {
  test("evidence: the previous rule gave two concurrent adds the same coordinates", () => {
    const a = replica(),
      b = replica();
    const la = fromYjs(a)!.layout,
      lb = fromYjs(b)!.layout;
    expect(legacy(la)).toEqual(legacy(lb));
  });

  test("placeNew never lands on an occupied slot", () => {
    const l = base().layout;
    const p = placeNew(l);
    expect(anyOverlap([...l, { id: "n", ...p }])).toBe(false);
    // a crowded last column still yields a free slot
    const crowded: Pos[] = [...l];
    for (let i = 0; i < 12; i++) {
      const q = placeNew(crowded);
      expect(anyOverlap([...crowded, { id: "c" + i, ...q }])).toBe(false);
      crowded.push({ id: "c" + i, ...q });
    }
  });

  test("a solo user still gets the familiar left-to-right append", () => {
    const l = base().layout;
    const last = Math.max(...l.map((p) => p.x));
    expect(placeNew(l)).toEqual({ x: last + 276, y: 0 });
  });

  test("two editors add different components concurrently at the identical slot: replicas converge to distinct, identical display positions", () => {
    const a = replica(),
      b = replica();
    const slot = placeNew(fromYjs(a)!.layout);
    expect(placeNew(fromYjs(b)!.layout)).toEqual(slot); // the concurrent collision, reproduced
    addComponent(
      a,
      {
        kind: "cache",
        id: "cache1",
        capacity: 50,
        hit: 1,
        miss: 2,
        ttl: 2000,
        coalesce: true,
      },
      slot,
    );
    addComponent(
      b,
      { kind: "bucket", id: "bucket1", burst: 10, cost: 1, refill: 80 },
      slot,
    );
    sync(a, b);
    const la = fromYjs(a)!.layout,
      lb = fromYjs(b)!.layout;
    expect(la).toEqual(lb); // CRDT convergence preserved
    expect(la.find((p) => p.id === "cache1")).toBeDefined();
    expect(anyOverlap(la)).toBe(false); // neither component hides the other
    // the id order decides: the earlier id keeps the stored slot, the later one is moved
    expect(la.find((p) => p.id === "bucket1")).toEqual({
      id: "bucket1",
      ...slot,
    });
    expect(la.find((p) => p.id === "cache1")).not.toEqual({
      id: "cache1",
      ...slot,
    });
  });

  test("separateCoincident is pure, idempotent and leaves user-chosen positions alone", () => {
    const l: Pos[] = [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 0, y: 0 },
      { id: "c", x: 40, y: 20 }, // deliberately overlapping, user-controlled: untouched
      { id: "d", x: 0, y: 0 },
    ];
    const once = separateCoincident(l);
    expect(separateCoincident(once)).toEqual(once);
    expect(once.find((p) => p.id === "a")).toEqual({ id: "a", x: 0, y: 0 });
    expect(once.find((p) => p.id === "c")).toEqual({ id: "c", x: 40, y: 20 });
    expect(
      once
        .filter((p) => p.id === "b" || p.id === "d")
        .every((p) => p.x !== 0 || p.y !== 0),
    ).toBe(true);
    // input order does not matter
    expect(
      separateCoincident([...l].reverse()).sort((x, y) =>
        x.id < y.id ? -1 : 1,
      ),
    ).toEqual(once);
    expect(l[1]).toEqual({ id: "b", x: 0, y: 0 }); // input not mutated
  });

  test("a client that drags a component stores an explicit position that wins", () => {
    const a = replica();
    const slot = placeNew(fromYjs(a)!.layout);
    addComponent(
      a,
      { kind: "queue", id: "queue1", capacity: 40, retries: 2 },
      slot,
    );
    addComponent(
      a,
      {
        kind: "cache",
        id: "cache1",
        capacity: 50,
        hit: 1,
        miss: 2,
        ttl: 2000,
        coalesce: true,
      },
      slot,
    );
    const e = structuredClone(fromYjs(a)!);
    e.layout.find((p) => p.id === "cache1")!.x = 1234;
    e.layout.find((p) => p.id === "cache1")!.y = -321;
    applyToYjs(a, e);
    expect(fromYjs(a)!.layout.find((p) => p.id === "cache1")).toEqual({
      id: "cache1",
      x: 1234,
      y: -321,
    });
  });

  test("projection followed by applying it back writes nothing and does not loop", () => {
    const a = replica();
    const slot = placeNew(fromYjs(a)!.layout);
    addComponent(
      a,
      { kind: "queue", id: "queue1", capacity: 40, retries: 2 },
      slot,
    );
    addComponent(
      a,
      {
        kind: "cache",
        id: "cache1",
        capacity: 50,
        hit: 1,
        miss: 2,
        ttl: 2000,
        coalesce: true,
      },
      slot,
    );
    // The repair is display-only. (An earlier version wrote the repaired slot back on the first edit; the audit showed
    // that write could overwrite a collaborator's concurrent drag: see collab-placement-audit.test.ts.)
    expect(applyToYjs(a, fromYjs(a)!)).toBe(0);
    expect(applyToYjs(a, fromYjs(a)!)).toBe(0);
  });
});
