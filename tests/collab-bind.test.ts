import { describe, expect, test } from "vitest";
import { scenario } from "@archflow/contracts";
import {
  LOCAL,
  Y,
  applyToYjs,
  createUndo,
  fromYjs,
  type EditorDoc,
  createDoc,
  loadModel,
  seedUpdate,
  type Obj,
} from "@archflow/collab";

const model = () => JSON.parse(JSON.stringify(scenario(0))) as Obj;
const replica = () => {
  const d = createDoc();
  const m = model();
  const layout = (m["nodes"] as Obj[]).map((n, i) => ({
    id: n["id"] as string,
    x: i * 276,
    y: 0,
  }));
  Y.applyUpdate(d, seedUpdate(2, m, { layout }, "t"));
  return d;
};
const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), "remote");
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)), "remote");
};
const nodes = (e: EditorDoc) => e.model["nodes"] as Obj[];
const clone = (e: EditorDoc) => structuredClone(e);

describe("editor binding", () => {
  test("kind 1 documents are not exposed to the distributed editor", () => {
    const d = createDoc();
    loadModel(d, 1, {
      version: 1,
      architecture: { nodes: [], edges: [] },
    } as unknown as Obj);
    expect(fromYjs(d)).toBeNull();
  });

  test("round trip: applying the editor's own state is a no-op", () => {
    const d = replica();
    expect(applyToYjs(d, fromYjs(d)!)).toBe(0);
  });

  test("a field edit becomes one field-level operation and survives a concurrent edit to another field", () => {
    const a = replica(),
      b = replica();
    const ea = clone(fromYjs(a)!),
      eb = clone(fromYjs(b)!);
    const app = nodes(ea).findIndex((n) => n["kind"] === "app");
    nodes(ea)[app]!["slots"] = 17;
    nodes(eb)[app]!["service"] = { kind: "fixed", ms: 123 };
    expect(applyToYjs(a, ea)).toBe(1);
    expect(applyToYjs(b, eb)).toBe(1);
    sync(a, b);
    const m = nodes(fromYjs(a)!)[app]!;
    expect(m["slots"]).toBe(17);
    expect(m["service"]).toEqual({ kind: "fixed", ms: 123 });
    expect(fromYjs(a)).toEqual(fromYjs(b));
  });

  test("add, move and delete produce node, layout and edge operations", () => {
    const a = replica();
    const e = clone(fromYjs(a)!);
    const victim = nodes(e)[1]!["id"] as string;
    e.model["nodes"] = nodes(e).filter((n) => n["id"] !== victim);
    e.model["edges"] = (e.model["edges"] as Obj[]).filter(
      (x) => x["from"] !== victim && x["to"] !== victim,
    );
    e.layout = e.layout.filter((p) => p.id !== victim);
    e.layout[0] = { ...e.layout[0]!, x: 999 };
    applyToYjs(a, e);
    const back = fromYjs(a)!;
    expect(nodes(back).some((n) => n["id"] === victim)).toBe(false);
    expect(back.layout.find((p) => p.id === e.layout[0]!.id)!.x).toBe(999);
    expect(back.layout.length).toBe(nodes(back).length);
  });

  test("concurrent delete of a node and creation of an edge to it follows the documented rule: no dangling edge", () => {
    const a = replica(),
      b = replica();
    const ea = clone(fromYjs(a)!);
    const [n0, n1] = nodes(ea).map((n) => n["id"] as string);
    const eb = clone(fromYjs(b)!);
    ea.model["nodes"] = nodes(ea).filter((n) => n["id"] !== n1);
    ea.model["edges"] = (ea.model["edges"] as Obj[]).filter(
      (x) => x["from"] !== n1 && x["to"] !== n1,
    );
    ea.layout = ea.layout.filter((p) => p.id !== n1);
    (eb.model["edges"] as Obj[]).push({
      from: n0,
      to: n1,
      port: "extra",
      input: "in",
      delay: 1,
      weight: 1,
    } as unknown as Obj);
    applyToYjs(a, ea);
    applyToYjs(b, eb);
    sync(a, b);
    const m = fromYjs(a)!;
    const ids = new Set(nodes(m).map((n) => n["id"]));
    for (const edge of m.model["edges"] as Obj[]) {
      expect(ids.has(edge["from"] as string)).toBe(true);
      expect(ids.has(edge["to"] as string)).toBe(true);
    }
    expect(fromYjs(a)).toEqual(fromYjs(b));
  });

  test("undo reverts only this user's own edits, not a collaborator's", () => {
    const a = replica(),
      b = replica();
    const undo = createUndo(a);
    const ea = clone(fromYjs(a)!);
    nodes(ea)[0]!["label"] = "mine";
    applyToYjs(a, ea, LOCAL);
    undo.stopCapturing();
    const eb = clone(fromYjs(b)!);
    const other = nodes(eb).findIndex((n) => n["kind"] === "app");
    nodes(eb)[other]!["slots"] = 41;
    applyToYjs(b, eb, LOCAL);
    sync(a, b);
    expect(nodes(fromYjs(a)!)[other]!["slots"]).toBe(41);
    undo.undo();
    const after = fromYjs(a)!;
    expect(nodes(after)[0]!["label"]).toBeUndefined();
    expect(nodes(after)[other]!["slots"]).toBe(41); // collaborator's edit is untouched
    undo.redo();
    expect(nodes(fromYjs(a)!)[0]!["label"]).toBe("mine");
  });

  test("seed transactions are not undoable", () => {
    const a = createDoc();
    const undo = createUndo(a);
    Y.applyUpdate(a, seedUpdate(2, model(), {}, "t"), "seed");
    expect(undo.canUndo()).toBe(false);
  });

  test("applying remote state never re-emits operations (no feedback loop)", () => {
    const a = replica(),
      b = replica();
    const ea = clone(fromYjs(a)!);
    nodes(ea)[0]!["label"] = "x";
    applyToYjs(a, ea);
    sync(a, b);
    let updates = 0;
    b.on("update", () => updates++);
    const seen = fromYjs(b)!;
    expect(applyToYjs(b, seen)).toBe(0);
    expect(updates).toBe(0);
  });
});
