import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { scenario } from "@archflow/contracts";
import {
  BOX_H,
  BOX_W,
  STEP_X,
  Y,
  applyToYjs,
  canonicalJson,
  createDoc,
  createUndo,
  fingerprint,
  fromYjs,
  placeNew,
  replay,
  seedUpdate,
  separateCoincident,
  type EditorDoc,
  type Obj,
  type Pos,
} from "@archflow/collab";

/**
 * Audit of collision-aware placement and deterministic repair (Phase 6 closure). Every test uses real Yjs replicas and
 * the real binding; none of them reaches into private state.
 */
const seeded = () => {
  const m = JSON.parse(JSON.stringify(scenario(1))) as Obj;
  const layout = (m["nodes"] as Obj[]).map((n, i) => ({
    id: n["id"] as string,
    x: i * 276,
    y: 0,
  }));
  return seedUpdate(2, m, { layout }, "t");
};
const SEED = seeded();
const replica = (clientID?: number) => {
  const d = createDoc();
  Y.applyUpdate(d, SEED);
  if (clientID !== undefined) d.clientID = clientID;
  return d;
};
const sync = (...ds: Y.Doc[]) => {
  for (let pass = 0; pass < 2; pass++)
    for (const a of ds)
      for (const b of ds)
        if (a !== b)
          Y.applyUpdate(
            b,
            Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)),
            "remote",
          );
};
const overlap = (a: Pos, b: Pos) =>
  Math.abs(a.x - b.x) < BOX_W && Math.abs(a.y - b.y) < BOX_H;
const anyOverlap = (l: Pos[]) =>
  l.some((a, i) => l.slice(i + 1).some((b) => overlap(a, b)));
const cache = (id: string): Obj => ({
  kind: "cache",
  id,
  capacity: 50,
  hit: 1,
  miss: 2,
  ttl: 2000,
  coalesce: true,
});
function add(d: Y.Doc, node: Obj, pos?: { x: number; y: number }, o?: unknown) {
  const e = structuredClone(fromYjs(d)!) as EditorDoc;
  (e.model["nodes"] as Obj[]).push(node);
  e.layout.push({ id: node["id"] as string, ...(pos ?? placeNew(e.layout)) });
  return applyToYjs(d, e, ...(o === undefined ? [] : [o]));
}
const shown = (d: Y.Doc) =>
  fromYjs(d)!.layout.sort((a, b) => (a.id < b.id ? -1 : 1));

describe("placement audit", () => {
  test("simultaneous additions by many clients converge to distinct, non-overlapping positions", () => {
    const ds = [replica(), replica(), replica(), replica(), replica()];
    ds.forEach((d, i) => add(d, cache("c" + i)));
    sync(...ds);
    const first = shown(ds[0]!);
    for (const d of ds) expect(shown(d)).toEqual(first);
    expect(first.length).toBe(
      (scenario(1) as unknown as { nodes: unknown[] }).nodes.length + 5,
    );
    expect(anyOverlap(first)).toBe(false);
  });

  test("the displayed layout does not depend on the order updates arrive in", () => {
    const authors = [replica(11), replica(22), replica(33)];
    authors.forEach((d, i) => add(d, cache("n" + i), { x: 2000, y: 0 }));
    const updates = authors.map((d) => Y.encodeStateAsUpdate(d));
    const perms = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    const seen = perms.map((p) => {
      const d = replica(99);
      for (const i of p) Y.applyUpdate(d, updates[i]!, "remote");
      return JSON.stringify(shown(d));
    });
    expect(new Set(seen).size).toBe(1);
    expect(anyOverlap(JSON.parse(seen[0]!))).toBe(false);
  });

  test("an unrelated edit does not turn the repair into a position write that can overwrite a collaborator's drag", () => {
    // Regression for a defect found in this audit: applyToYjs used to persist every displayed (repaired) position,
    // so an edit to one component also wrote the position of another, and that write could win against a concurrent
    // drag. Checked with both client-id orderings because Yjs breaks concurrent-write ties by client id.
    for (const [pid, qid] of [
      [1000, 2000],
      [2000, 1000],
    ] as const) {
      const a = replica(),
        b = replica();
      add(a, cache("cache1"), { x: 2000, y: 0 });
      add(
        b,
        { kind: "bucket", id: "bucket1", burst: 10, cost: 1, refill: 80 },
        {
          x: 2000,
          y: 0,
        },
      );
      sync(a, b);
      const moved = shown(a).find((p) => p.id === "cache1")!;
      expect(moved).not.toEqual({ id: "cache1", x: 2000, y: 0 }); // it is displayed apart
      const p = replica(pid),
        q = replica(qid);
      Y.applyUpdate(p, Y.encodeStateAsUpdate(a), "remote");
      Y.applyUpdate(q, Y.encodeStateAsUpdate(a), "remote");
      p.clientID = pid;
      q.clientID = qid;
      // P edits an unrelated field; Q, offline, drags the repaired component.
      const e = structuredClone(fromYjs(p)!) as EditorDoc;
      const other = (e.model["nodes"] as Obj[]).find(
        (n) => n["id"] === "cache1",
      )!;
      void other;
      const bucket = (e.model["nodes"] as Obj[]).find(
        (n) => n["id"] === "bucket1",
      )!;
      bucket["burst"] = 12;
      applyToYjs(p, e);
      const f = structuredClone(fromYjs(q)!);
      f.layout.find((l) => l.id === "cache1")!.x = 1234;
      f.layout.find((l) => l.id === "cache1")!.y = -321;
      applyToYjs(q, f);
      sync(p, q);
      for (const d of [p, q])
        expect(shown(d).find((l) => l.id === "cache1")).toEqual({
          id: "cache1",
          x: 1234,
          y: -321,
        });
      expect(shown(p)).toEqual(shown(q));
    }
  });

  test("applying the projection back to the document is a no-op: no update loop", () => {
    const a = replica(),
      b = replica();
    add(a, cache("cache1"), { x: 2000, y: 0 });
    add(b, cache("cache2"), { x: 2000, y: 0 });
    sync(a, b);
    let updates = 0;
    a.on("update", () => updates++);
    for (let i = 0; i < 5; i++) expect(applyToYjs(a, fromYjs(a)!)).toBe(0);
    expect(updates).toBe(0);
    // a remote update does not make a reflecting client write anything either
    add(b, cache("cache3"), { x: 2000, y: 0 });
    sync(a, b);
    expect(applyToYjs(a, fromYjs(a)!)).toBe(0);
    expect(applyToYjs(b, fromYjs(b)!)).toBe(0);
  });

  test("components at different, deliberately overlapping positions are never moved", () => {
    const a = replica();
    add(a, cache("x1"), { x: 3000, y: 0 });
    add(a, cache("x2"), { x: 3060, y: 40 }); // overlaps x1 on screen, but is a position the user chose
    sync(a);
    const l = shown(a);
    expect(l.find((p) => p.id === "x1")).toEqual({ id: "x1", x: 3000, y: 0 });
    expect(l.find((p) => p.id === "x2")).toEqual({ id: "x2", x: 3060, y: 40 });
    // Known limit, by design: two components stored at exactly the same coordinates cannot be told apart from a
    // concurrent-add collision, so one is always displayed apart.
    const s = separateCoincident([
      { id: "p", x: 5, y: 5 },
      { id: "q", x: 5, y: 5 },
    ]);
    expect(s[0]).toEqual({ id: "p", x: 5, y: 5 });
    expect(s[1]).not.toEqual({ id: "q", x: 5, y: 5 });
  });

  test("undo and redo of the local add are exact and never touch a collaborator's component", () => {
    const a = replica(),
      b = replica();
    const um = createUndo(a);
    add(a, cache("cache1"), { x: 2000, y: 0 });
    um.stopCapturing();
    add(
      b,
      { kind: "bucket", id: "bucket1", burst: 10, cost: 1, refill: 80 },
      {
        x: 2000,
        y: 0,
      },
    );
    sync(a, b);
    const ids = () =>
      shown(a)
        .map((p) => p.id)
        .join(",");
    expect(ids()).toContain("cache1");
    um.undo();
    sync(a, b);
    expect(ids()).not.toContain("cache1");
    expect(ids()).toContain("bucket1");
    expect(shown(a)).toEqual(shown(b));
    // the survivor alone is shown at its stored slot
    expect(shown(a).find((p) => p.id === "bucket1")).toEqual({
      id: "bucket1",
      x: 2000,
      y: 0,
    });
    um.redo();
    sync(a, b);
    expect(ids()).toContain("cache1");
    expect(anyOverlap(shown(a))).toBe(false);
    expect(shown(a)).toEqual(shown(b));
  });

  test("a client that was offline and reconnects, or receives the same updates twice, adds no conflict", () => {
    const a = replica(),
      b = replica(),
      off = replica();
    add(a, cache("ca"));
    add(b, cache("cb"));
    add(off, cache("co")); // offline: has seen neither
    sync(a, b);
    const before = JSON.stringify(shown(a));
    sync(a, b, off); // reconnect
    sync(a, b, off); // and again: idempotent
    expect(shown(a)).toEqual(shown(off));
    expect(shown(b)).toEqual(shown(off));
    expect(anyOverlap(shown(off))).toBe(false);
    expect(shown(a).length).toBe(JSON.parse(before).length + 1);
    for (const d of [a, b, off]) expect(applyToYjs(d, fromYjs(d)!)).toBe(0);
  });

  test("slot geometry covers the rendered component size, and crowds of additions stay apart", () => {
    const css = readFileSync(
      new URL("../apps/web/src/distributed.css", import.meta.url),
      "utf8",
    );
    const w = Number(/\.infra\s*\{[^}]*?width:\s*(\d+)px/s.exec(css)?.[1]);
    expect(w).toBeGreaterThan(0);
    expect(BOX_W).toBeGreaterThanOrEqual(w);
    expect(STEP_X).toBeGreaterThanOrEqual(BOX_W);
    const crowd: Pos[] = Array.from({ length: 30 }, (_, i) => ({
      id: "k" + String(i).padStart(2, "0"),
      x: 700,
      y: 0,
    }));
    expect(anyOverlap(separateCoincident(crowd))).toBe(false);
  });

  test("placement never changes the simulation model, its manifest or its fingerprint", async () => {
    const a = replica(),
      b = replica();
    const fp = async (d: Y.Doc) => fingerprint(await replay(fromYjs(d)!.model));
    const before = await fp(a);
    const m1 = canonicalJson(fromYjs(a)!.model);
    // drag every component somewhere else, on one replica, and sync
    const e = structuredClone(fromYjs(a)!);
    e.layout.forEach((p, i) => {
      p.x = 90 * i;
      p.y = -30 * i;
    });
    applyToYjs(a, e);
    sync(a, b);
    expect(canonicalJson(fromYjs(a)!.model)).toBe(m1);
    expect(canonicalJson(fromYjs(b)!.model)).toBe(m1);
    expect(JSON.stringify(fromYjs(a)!.model)).not.toMatch(/"layout"/);
    expect(await fp(a)).toBe(before);
    expect(await fp(b)).toBe(before);
  }, 60_000);
});
