import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parseGraph, parseManifest, scenario } from "@archflow/contracts";
import {
  LIMITS,
  Y,
  seedUpdate,
  addEdge,
  addNode,
  canonicalJson,
  checkStructure,
  createDoc,
  edgeKey,
  isEmpty,
  loadModel,
  materialize,
  removeNode,
  setLayout,
  setNodeField,
  setSetting,
  type Obj,
} from "@archflow/collab";
const manifest = JSON.parse(
  readFileSync("examples/manifest.json", "utf8"),
) as Obj;

const graph = () => JSON.parse(JSON.stringify(scenario(0))) as Obj;
function pair(seed: () => Y.Doc = () => seeded()) {
  const a = seed(),
    b = createDoc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  return [a, b] as const;
}
function seeded(g = graph()) {
  const d = createDoc();
  loadModel(d, 2, g, {}, "t");
  return d;
}
const sync = (...docs: Y.Doc[]) => {
  for (let round = 0; round < 2; round++)
    for (const x of docs)
      for (const y of docs)
        if (x !== y)
          Y.applyUpdate(y, Y.encodeStateAsUpdate(x, Y.encodeStateVector(y)));
};
const same = (...docs: Y.Doc[]) =>
  docs
    .slice(1)
    .every(
      (d) =>
        canonicalJson(materialize(d)) === canonicalJson(materialize(docs[0]!)),
    );

describe("document round trip", () => {
  test("a distributed graph survives load, materialize and the contract parser unchanged", () => {
    const g = graph();
    const m = materialize(seeded(g))!;
    expect(m.kind).toBe(2);
    expect(canonicalJson(m.model)).toBe(canonicalJson(g));
    expect(canonicalJson(parseGraph(JSON.stringify(m.model)))).toBe(
      canonicalJson(g),
    );
  });
  test("a serial manifest survives the same round trip", () => {
    const d = createDoc();
    loadModel(d, 1, manifest as unknown as Obj, {}, "t");
    const m = materialize(d)!;
    expect(canonicalJson(m.model)).toBe(canonicalJson(manifest));
    expect(() => parseManifest(JSON.stringify(m.model))).not.toThrow();
  });
  test("an empty document materializes to null", () => {
    expect(materialize(createDoc())).toBeNull();
    expect(isEmpty(createDoc())).toBe(true);
  });
  test("layout round trips through the editor bag", () => {
    const d = seeded();
    const id = String((graph()["nodes"] as Obj[])[0]!["id"]);
    setLayout(d, id, 10, 20);
    expect(materialize(d)!.editor["layout"]).toEqual([
      { id, name: "", x: 10, y: 20 },
    ]);
  });
});

describe("add and delete churn", () => {
  test("repeatedly adding and deleting a node does not grow the order arrays (unbounded-growth regression)", () => {
    const d = createDoc();
    Y.applyUpdate(d, seedUpdate(2, graph()));
    const before = Y.encodeStateAsUpdate(d).byteLength;
    const node = (graph()["nodes"] as Obj[])[1]!;
    for (let i = 0; i < 300; i++) {
      addNode(d, { ...node, id: "tmp" }, { x: 0, y: 0, name: "" });
      removeNode(d, "tmp");
    }
    expect(d.getArray("nodeOrder").length).toBe(
      (graph()["nodes"] as Obj[]).length,
    );
    // Yjs keeps tombstones, so churn costs a bounded amount per cycle (about 31 bytes measured), never an order entry.
    expect(Y.encodeStateAsUpdate(d).byteLength - before).toBeLessThan(300 * 40);
  });
  test("a concurrent re-add survives the other replica's delete", () => {
    const a = createDoc(),
      b = createDoc();
    const seed = seedUpdate(2, graph());
    Y.applyUpdate(a, seed);
    Y.applyUpdate(b, seed);
    const node = (graph()["nodes"] as Obj[])[1]!;
    addNode(a, { ...node, id: "tmp" });
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    removeNode(b, "tmp");
    addNode(a, { ...node, id: "tmp", label: "again" });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(materialize(a)).toEqual(materialize(b));
  });
});

describe("deterministic seeding", () => {
  test("seeding the same version twice yields byte-identical updates that integrate once", () => {
    const u1 = seedUpdate(2, graph()),
      u2 = seedUpdate(2, graph());
    expect(Buffer.from(u1).equals(Buffer.from(u2))).toBe(true);
    const a = createDoc(),
      b = createDoc();
    Y.applyUpdate(a, u1);
    Y.applyUpdate(b, u2);
    setNodeField(
      a,
      String(
        (graph()["nodes"] as Obj[]).find((n) => n["kind"] === "app")!["id"],
      ),
      "slots",
      21,
    );
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const app = (materialize(b)!.model["nodes"] as Obj[]).find(
      (n) => n["kind"] === "app",
    )!;
    expect(app["slots"]).toBe(21); // the edit made on one seed applies to the other, it is not lost
    expect((materialize(b)!.model["nodes"] as Obj[]).length).toBe(
      (graph()["nodes"] as Obj[]).length,
    );
  });
});

describe("conflict behaviour (ADR 006)", () => {
  const first = () => String((graph()["nodes"] as Obj[])[0]!["id"]);
  const appNode = () =>
    (graph()["nodes"] as Obj[]).find((n) => n["kind"] === "app")!;

  test("different fields of one node, edited concurrently, both survive", () => {
    const [a, b] = pair();
    const id = String(appNode()["id"]);
    setNodeField(a, id, "slots", 7);
    setNodeField(b, id, "waiting", 33);
    sync(a, b);
    const n = (materialize(a)!.model["nodes"] as Obj[]).find(
      (x) => x["id"] === id,
    )! as Obj;
    expect(n["slots"]).toBe(7);
    expect(n["waiting"]).toBe(33);
    expect(same(a, b)).toBe(true);
  });
  test("the same field edited concurrently converges to one of the values on every replica", () => {
    const [a, b] = pair();
    const id = String(appNode()["id"]);
    setNodeField(a, id, "slots", 3);
    setNodeField(b, id, "slots", 9);
    sync(a, b);
    expect(same(a, b)).toBe(true);
    const v = (materialize(a)!.model["nodes"] as Obj[]).find(
      (x) => x["id"] === id,
    )!["slots"] as number;
    expect([3, 9]).toContain(v);
  });
  test("deleting a node discards a concurrent edit of that node (deletion wins)", () => {
    const [a, b] = pair();
    const id = String(appNode()["id"]);
    removeNode(a, id);
    setNodeField(b, id, "slots", 99);
    sync(a, b);
    expect(same(a, b)).toBe(true);
    expect(
      (materialize(a)!.model["nodes"] as Obj[]).some((n) => n["id"] === id),
    ).toBe(false);
  });
  test("an edge created to a concurrently deleted node is omitted and revives with the node", () => {
    const [a, b] = pair();
    const src = first(),
      target = String(appNode()["id"]);
    removeNode(a, target);
    addEdge(b, {
      from: src,
      to: target,
      port: "branch",
      input: "call",
      delay: 0,
      weight: 1,
    });
    sync(a, b);
    expect(same(a, b)).toBe(true);
    const edges = materialize(a)!.model["edges"] as Obj[];
    expect(edges.some((e) => e["to"] === target)).toBe(false); // omitted, no dangling reference
    const ids = new Set(
      (materialize(a)!.model["nodes"] as Obj[]).map((n) => n["id"]),
    );
    expect(edges.every((e) => ids.has(e["from"]) && ids.has(e["to"]))).toBe(
      true,
    ); // no dangling reference
    // The draft may now be semantically invalid (that is allowed); execution would be refused by the parser.
    expect(() => parseGraph(JSON.stringify(materialize(a)!.model))).toThrow();
    const key = edgeKey({ from: src, to: target, port: "branch" });
    expect(a.getMap("edges").has(key)).toBe(true); // the CRDT entry itself survives
  });
  test("two clients adding the same edge produce exactly one edge", () => {
    const [a, b] = pair();
    const nodes = graph()["nodes"] as Obj[];
    const e = {
      from: String(nodes[0]!["id"]),
      to: String(nodes[1]!["id"]),
      port: "backend",
      input: "call",
      delay: 1,
      weight: 1,
    };
    addEdge(a, e);
    addEdge(b, e);
    sync(a, b);
    const edges = (materialize(a)!.model["edges"] as Obj[]).filter(
      (x) =>
        x["port"] === "backend" && x["from"] === e.from && x["to"] === e.to,
    );
    expect(edges.length).toBe(1);
    expect(same(a, b)).toBe(true);
  });
  test("concurrent creation of different nodes keeps both; the order is identical everywhere", () => {
    const [a, b] = pair();
    addNode(a, {
      kind: "app",
      id: "svcA",
      slots: 1,
      waiting: 1,
      service: { kind: "fixed", ms: 1 },
    });
    addNode(b, {
      kind: "app",
      id: "svcB",
      slots: 2,
      waiting: 2,
      service: { kind: "fixed", ms: 2 },
    });
    sync(a, b);
    const ids = (materialize(a)!.model["nodes"] as Obj[]).map((n) => n["id"]);
    expect(ids).toContain("svcA");
    expect(ids).toContain("svcB");
    expect(same(a, b)).toBe(true);
  });
  test("two clients creating the same node id yield a single node", () => {
    const [a, b] = pair();
    addNode(a, {
      kind: "app",
      id: "dup",
      slots: 1,
      waiting: 1,
      service: { kind: "fixed", ms: 1 },
    });
    addNode(b, {
      kind: "app",
      id: "dup",
      slots: 5,
      waiting: 5,
      service: { kind: "fixed", ms: 5 },
    });
    sync(a, b);
    expect(
      (materialize(a)!.model["nodes"] as Obj[]).filter((n) => n["id"] === "dup")
        .length,
    ).toBe(1);
    expect(same(a, b)).toBe(true);
  });
  test("settings edits to different sections merge", () => {
    const [a, b] = pair();
    setSetting(a, "seed", 1);
    setSetting(b, "retry", { ...(graph()["retry"] as Obj), retries: 4 });
    sync(a, b);
    const m = materialize(a)!.model;
    expect(m["seed"]).toBe(1);
    expect((m["retry"] as Obj)["retries"]).toBe(4);
  });
  test("single-client node deletion removes its edges, so no orphan appears", () => {
    const d = seeded();
    removeNode(d, String(appNode()["id"]));
    const m = materialize(d)!.model;
    const ids = new Set((m["nodes"] as Obj[]).map((n) => n["id"]));
    for (const e of m["edges"] as Obj[])
      expect(ids.has(e["from"]) && ids.has(e["to"])).toBe(true);
  });
});

describe("convergence", () => {
  test("random concurrent edit sequences converge regardless of delivery order and duplication", () => {
    let s = 12345;
    const rnd = (n: number) => (s = (s * 1103515245 + 12345) & 0x7fffffff) % n;
    for (let trial = 0; trial < 60; trial++) {
      const base = seeded();
      const seedUpdate = Y.encodeStateAsUpdate(base);
      const docs = [
        base,
        ...[1, 2].map(() =>
          (() => {
            const d = createDoc();
            Y.applyUpdate(d, Y.encodeStateAsUpdate(base));
            return d;
          })(),
        ),
      ];
      const log: Uint8Array[] = [];
      docs.forEach((d) => d.on("update", (u: Uint8Array) => log.push(u)));
      for (let step = 0; step < 25; step++) {
        const d = docs[rnd(3)]!;
        const ids = (materialize(d)!.model["nodes"] as Obj[]).map((n) =>
          String(n["id"]),
        );
        const pick = ids[rnd(ids.length)] ?? "x";
        const op = rnd(6);
        if (op === 0)
          addNode(d, {
            kind: "app",
            id: "n" + rnd(8),
            slots: rnd(5) + 1,
            waiting: 1,
            service: { kind: "fixed", ms: 1 },
          });
        else if (op === 1 && ids.length > 2) removeNode(d, pick);
        else if (op === 2) setNodeField(d, pick, "slots", rnd(50) + 1);
        else if (op === 3)
          addEdge(d, {
            from: pick,
            to: ids[rnd(ids.length)] ?? pick,
            port: "next",
            input: "call",
            delay: rnd(5),
            weight: 1,
          });
        else if (op === 4) setLayout(d, pick, rnd(500), rnd(500));
        else setSetting(d, "seed", rnd(1000));
      }
      // fresh replicas receive every logged update shuffled and duplicated
      const fresh = [createDoc(), createDoc()];
      fresh.forEach((f, i) => {
        const order = [...log, ...log.slice(0, 7)];
        for (let k = order.length - 1; k > 0; k--) {
          const j = (rnd(k + 1) + i) % (k + 1);
          [order[k], order[j]] = [order[j]!, order[k]!];
        }
        Y.applyUpdate(f, seedUpdate);
        for (const u of order) Y.applyUpdate(f, u);
      });
      sync(...docs);
      expect(same(...docs, ...fresh)).toBe(true);
    }
  });
});

describe("structural limits for untrusted updates", () => {
  const applied = (build: (d: Y.Doc) => void) => {
    const d = seeded();
    build(d);
    return checkStructure(d);
  };
  test("a normal document passes", () =>
    expect(checkStructure(seeded())).toEqual({ ok: true }));
  test("unexpected root types are rejected", () => {
    expect(applied((d) => d.getMap("evil").set("k", 1))).toMatchObject({
      ok: false,
    });
  });
  test("nested shared types inside a node are rejected", () => {
    expect(
      applied((d) => {
        const n = d.getMap<Y.Map<unknown>>("nodes");
        const first = [...n.values()][0]!;
        first.set("nest", new Y.Map());
      }),
    ).toMatchObject({ ok: false });
  });
  test("too many nodes, oversized values and invalid keys are rejected", () => {
    expect(
      applied((d) => {
        for (let i = 0; i <= LIMITS.nodes; i++)
          addNode(d, { id: "k" + i, kind: "app" });
      }),
    ).toMatchObject({ ok: false, reason: "too many nodes" });
    expect(
      applied((d) => setSetting(d, "big", "x".repeat(LIMITS.valueBytes + 1))),
    ).toMatchObject({ ok: false, reason: "value too large" });
    expect(
      applied((d) =>
        d.getMap<Y.Map<unknown>>("nodes").set("bad key!", new Y.Map()),
      ),
    ).toMatchObject({ ok: false });
  });
  test("a document over the size ceiling is rejected", () => {
    expect(
      applied((d) => {
        for (let i = 0; i < 200; i++)
          setSetting(d, "s" + i, "y".repeat(LIMITS.valueBytes - 100) + i);
      }),
    ).toMatchObject({ ok: false });
  });
});
