/**
 * Pure binding between the editor's document shape and the shared Yjs document (ADR 006).
 * The editor keeps its own immutable `Doc`; this module converts in both directions and never holds React state,
 * so the feedback-loop rules are testable without a browser:
 *   local edit  -> `applyToYjs` inside a transaction tagged LOCAL -> observers see origin LOCAL and skip re-render
 *                  only when the materialised result equals what the editor already holds
 *   remote edit -> observers see another origin -> `fromYjs` -> editor state
 */
import * as Y from "yjs";
import { separateCoincident } from "./placement.js";
import {
  addEdge,
  addNode,
  canonicalJson,
  edgeKey,
  materialize,
  patchEdge,
  patchNode,
  removeEdge,
  removeNode,
  setLayout,
  setSetting,
  undoScope,
  unsetSetting,
  type Json,
  type Obj,
} from "./doc.js";

export const LOCAL = Symbol("archflow-local-edit");

export type Pos = { id: string; x: number; y: number };
export type EditorDoc = { editorVersion: 2; model: Obj; layout: Pos[] };

const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);

type Mat = NonNullable<ReturnType<typeof materialize>>;

/** The layout every replica shows for a shared document: stored positions, with identical ones displayed apart. */
function displayLayout(m: Mat): Pos[] {
  const ids = arr(m.model["nodes"]).map((n) => String(n["id"]));
  const placed = new Map(
    arr(m.editor["layout"]).map((l) => [String(l["id"]), l]),
  );
  // Stored positions are shared state; identical ones (a concurrency artifact) are shown at distinct slots.
  return separateCoincident(
    ids.map((id, i) => {
      const l = placed.get(id);
      return {
        id,
        x: typeof l?.["x"] === "number" ? l["x"] : i * 276,
        y: typeof l?.["y"] === "number" ? l["y"] : 0,
      };
    }),
  );
}

/** Distributed documents only (kind 2). Serial documents are not collaborative (docs/collab/scope.md). */
export function fromYjs(doc: Y.Doc): EditorDoc | null {
  const m = materialize(doc);
  if (!m || m.kind !== 2) return null;
  return { editorVersion: 2, model: m.model, layout: displayLayout(m) };
}

function diffFields(prev: Obj, next: Obj) {
  const set: Obj = {};
  const unset: string[] = [];
  for (const [k, v] of Object.entries(next))
    if (!same(prev[k], v)) set[k] = v as Json;
  for (const k of Object.keys(prev)) if (!(k in next)) unset.push(k);
  return { set, unset, any: Object.keys(set).length > 0 || unset.length > 0 };
}

/**
 * Writes the difference between what the shared document holds now and `next` as one transaction.
 * Field-granular: two users editing different fields of one node never overwrite each other.
 * Returns the number of CRDT operations issued (0 means the edit was already reflected).
 */
export function applyToYjs(
  doc: Y.Doc,
  next: EditorDoc,
  origin: unknown = LOCAL,
): number {
  const cur = materialize(doc);
  if (!cur) throw new Error("Shared document is not initialised");
  let ops = 0;
  doc.transact(() => {
    const curNodes = new Map(
      arr(cur.model["nodes"]).map((n) => [String(n["id"]), n]),
    );
    const nextNodes = arr(next.model["nodes"]);
    const nextIds = new Set(nextNodes.map((n) => String(n["id"])));
    const pos = new Map(next.layout.map((p) => [p.id, p]));
    for (const id of curNodes.keys())
      if (!nextIds.has(id)) {
        removeNode(doc, id);
        ops++;
      }
    for (const n of nextNodes) {
      const id = String(n["id"]);
      const old = curNodes.get(id);
      if (!old) {
        const p = pos.get(id);
        addNode(doc, n, p ? { x: p.x, y: p.y, name: "" } : undefined);
        ops++;
      } else {
        const d = diffFields(old, n);
        if (d.any) {
          patchNode(doc, id, d.set, d.unset);
          ops++;
        }
      }
    }
    const curEdges = new Map(
      arr(cur.model["edges"]).map((e) => [edgeKey(e), e]),
    );
    const nextEdges = new Map(
      arr(next.model["edges"]).map((e) => [edgeKey(e), e]),
    );
    for (const k of curEdges.keys())
      if (!nextEdges.has(k)) {
        removeEdge(doc, k);
        ops++;
      }
    for (const [k, e] of nextEdges) {
      const old = curEdges.get(k);
      if (!old) {
        addEdge(doc, e);
        ops++;
      } else {
        const d = diffFields(old, e);
        if (d.any) {
          patchEdge(doc, k, d.set, d.unset);
          ops++;
        }
      }
    }
    const curPos = new Map(
      arr(cur.editor["layout"]).map((l) => [String(l["id"]), l]),
    );
    // A position equal to what this replica already displays is not a user edit, even when the display repaired it
    // (`separateCoincident`). Writing it would turn an unrelated edit into a position write that can overwrite a
    // collaborator's concurrent drag.
    const shown = new Map(
      (cur.kind === 2 ? displayLayout(cur) : []).map((q) => [q.id, q]),
    );
    for (const p of next.layout) {
      const old = curPos.get(p.id);
      if (!nextIds.has(p.id)) continue;
      const s = shown.get(p.id);
      if (s && s.x === p.x && s.y === p.y && old) continue;
      if (!old || old["x"] !== p.x || old["y"] !== p.y) {
        setLayout(doc, p.id, p.x, p.y);
        ops++;
      }
    }
    for (const [k, v] of Object.entries(next.model)) {
      if (k === "nodes" || k === "edges") continue;
      if (!same(cur.model[k], v)) {
        setSetting(doc, k, v as Json);
        ops++;
      }
    }
    for (const k of Object.keys(cur.model))
      if (k !== "nodes" && k !== "edges" && !(k in next.model)) {
        unsetSetting(doc, k);
        ops++;
      }
  }, origin);
  return ops;
}

/**
 * Undo that only reverts the local user's own transactions. Remote and seed transactions are not tracked, so a
 * collaborator's edit is never reverted by this user's Ctrl+Z (Yjs UndoManager semantics, verified in tests).
 */
export function createUndo(doc: Y.Doc) {
  return new Y.UndoManager(undoScope(doc), {
    trackedOrigins: new Set([LOCAL]),
    captureTimeout: 400,
  });
}
