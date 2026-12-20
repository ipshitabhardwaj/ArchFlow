import * as Y from "yjs";

/** Document schema tag stored in `meta`; bump when the layout changes. */
export const SCHEMA = "archflow-collab/1";

export const LIMITS = {
  nodes: 256,
  edges: 512,
  fieldsPerNode: 64,
  keyLength: 96,
  valueBytes: 16 * 1024,
  docBytes: 2 * 1024 * 1024,
  updateBytes: 256 * 1024,
  awarenessBytes: 2048,
} as const;

export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [k: string]: Json };
export type Obj = { [k: string]: Json };
export type Kind = 1 | 2;
export type Editor = Obj;
export type Materialized = {
  kind: Kind;
  model: Obj;
  editor: Editor;
  name: string;
};

const ROOTS = [
  "meta",
  "nodes",
  "nodeOrder",
  "edges",
  "edgeOrder",
  "layout",
  "settings",
  "editor",
] as const;
const KEY = /^[A-Za-z][A-Za-z0-9_>:.|-]{0,95}$/;

/** Where nodes and edges live inside a model, per document kind. */
function parts(kind: Kind, model: Obj) {
  if (kind === 1) {
    const a = (model["architecture"] ?? {}) as Obj;
    return { holder: a, rest: (k: string) => k !== "architecture" };
  }
  return { holder: model, rest: (k: string) => k !== "nodes" && k !== "edges" };
}

export function edgeKey(e: Obj): string {
  const port =
    typeof e["port"] === "string"
      ? e["port"]
      : typeof e["kind"] === "string"
        ? e["kind"]
        : "";
  return `${String(e["from"])}>${String(e["to"])}:${port}`;
}

export function createDoc(): Y.Doc {
  return new Y.Doc();
}

function roots(doc: Y.Doc) {
  return {
    meta: doc.getMap<Json>("meta"),
    nodes: doc.getMap<Y.Map<Json>>("nodes"),
    nodeOrder: doc.getArray<string>("nodeOrder"),
    edges: doc.getMap<Y.Map<Json>>("edges"),
    edgeOrder: doc.getArray<string>("edgeOrder"),
    layout: doc.getMap<Y.Map<Json>>("layout"),
    settings: doc.getMap<Json>("settings"),
    editor: doc.getMap<Json>("editor"),
  };
}

export function isEmpty(doc: Y.Doc): boolean {
  return !doc.getMap("meta").has("schema");
}

function fieldMap(fields: Obj): Y.Map<Json> {
  const m = new Y.Map<Json>();
  for (const [k, v] of Object.entries(fields)) m.set(k, v);
  return m;
}

/** Initialise an empty document from a validated model. Used for first load and migration. */
export function loadModel(
  doc: Y.Doc,
  kind: Kind,
  model: Obj,
  editor: Editor = {},
  name = "Untitled",
  origin?: unknown,
) {
  doc.transact(() => {
    const r = roots(doc);
    r.meta.set("schema", SCHEMA);
    r.meta.set("kind", kind);
    r.meta.set("name", name);
    const { holder, rest } = parts(kind, model);
    for (const n of (holder["nodes"] ?? []) as Obj[])
      addNodeIn(r, n, undefined);
    for (const e of (holder["edges"] ?? []) as Obj[]) addEdgeIn(r, e);
    const layout = (editor["layout"] ?? []) as Obj[];
    for (const l of layout)
      if (typeof l["id"] === "string")
        r.layout.set(
          l["id"],
          fieldMap({
            x: l["x"] ?? 0,
            y: l["y"] ?? 0,
            name: l["name"] ?? "",
          } as Obj),
        );
    for (const [k, v] of Object.entries(model))
      if (rest(k)) r.settings.set(k, v);
    if (kind === 1)
      for (const [k, v] of Object.entries((model["architecture"] ?? {}) as Obj))
        if (k !== "nodes" && k !== "edges")
          r.settings.set("architecture." + k, v);
    for (const [k, v] of Object.entries(editor))
      if (k !== "layout") r.editor.set(k, v);
  }, origin);
}

function addNodeIn(r: ReturnType<typeof roots>, node: Obj, layout?: Obj) {
  const id = String(node["id"]);
  if (!r.nodes.has(id)) r.nodeOrder.push([id]);
  r.nodes.set(id, fieldMap(node));
  if (layout) r.layout.set(id, fieldMap(layout));
}

function addEdgeIn(r: ReturnType<typeof roots>, edge: Obj) {
  const key = edgeKey(edge);
  if (!r.edges.has(key)) r.edgeOrder.push([key]);
  r.edges.set(key, fieldMap(edge));
}

/** Fixed Yjs client id for seeding. Identical seeds are then identical structs, which Yjs integrates once. */
export const SEED_CLIENT_ID = 1;

/**
 * Update that initialises a document from a stored version. It is deterministic for a given input, so a
 * service that re-seeds after a crash before its first flush produces structs the surviving clients
 * already hold, instead of a competing "same node created twice" history.
 */
export function seedUpdate(
  kind: Kind,
  model: Obj,
  editor: Editor = {},
  name = "Untitled",
): Uint8Array {
  const d = new Y.Doc();
  d.clientID = SEED_CLIENT_ID;
  loadModel(d, kind, model, editor, name);
  const update = Y.encodeStateAsUpdate(d);
  d.destroy();
  return update;
}

// ---- editing API -------------------------------------------------------------------------

export function addNode(doc: Y.Doc, node: Obj, layout?: Obj, origin?: unknown) {
  doc.transact(() => addNodeIn(roots(doc), node, layout), origin);
}

/** Removes every occurrence of the given ids from an order array, so add/delete churn does not accumulate. */
function dropOrder(order: Y.Array<string>, ids: Set<string>) {
  for (let i = order.length - 1; i >= 0; i--)
    if (ids.has(order.get(i))) order.delete(i, 1);
}

/** Removes the node, its layout entry and the edges the local replica can see. */
export function removeNode(doc: Y.Doc, id: string, origin?: unknown) {
  doc.transact(() => {
    const r = roots(doc);
    r.nodes.delete(id);
    r.layout.delete(id);
    dropOrder(r.nodeOrder, new Set([id]));
    const gone = new Set<string>();
    for (const [k, e] of [...r.edges.entries()])
      if (e.get("from") === id || e.get("to") === id) {
        r.edges.delete(k);
        gone.add(k);
      }
    dropOrder(r.edgeOrder, gone);
  }, origin);
}

export function setNodeField(
  doc: Y.Doc,
  id: string,
  field: string,
  value: Json,
  origin?: unknown,
): boolean {
  const n = roots(doc).nodes.get(id);
  if (!n) return false;
  doc.transact(() => n.set(field, value), origin);
  return true;
}

/** Sets and removes several fields of one node in a single transaction. False when the node does not exist. */
export function patchNode(
  doc: Y.Doc,
  id: string,
  set: Obj,
  unset: string[] = [],
  origin?: unknown,
): boolean {
  const n = roots(doc).nodes.get(id);
  if (!n) return false;
  doc.transact(() => {
    for (const [k, v] of Object.entries(set)) n.set(k, v);
    for (const k of unset) n.delete(k);
  }, origin);
  return true;
}

/** Same for an edge, addressed by its key. */
export function patchEdge(
  doc: Y.Doc,
  key: string,
  set: Obj,
  unset: string[] = [],
  origin?: unknown,
): boolean {
  const e = roots(doc).edges.get(key);
  if (!e) return false;
  doc.transact(() => {
    for (const [k, v] of Object.entries(set)) e.set(k, v);
    for (const k of unset) e.delete(k);
  }, origin);
  return true;
}

export function unsetSetting(doc: Y.Doc, key: string, origin?: unknown) {
  doc.transact(() => roots(doc).settings.delete(key), origin);
}

/** The shared types an undo manager should scope to: everything that is durable document state. */
export function undoScope(doc: Y.Doc): Y.AbstractType<any>[] {
  const r = roots(doc);
  return [r.nodes, r.nodeOrder, r.edges, r.edgeOrder, r.layout, r.settings];
}

export function addEdge(doc: Y.Doc, edge: Obj, origin?: unknown) {
  doc.transact(() => addEdgeIn(roots(doc), edge), origin);
}

export function removeEdge(doc: Y.Doc, key: string, origin?: unknown) {
  doc.transact(() => {
    const r = roots(doc);
    r.edges.delete(key);
    dropOrder(r.edgeOrder, new Set([key]));
  }, origin);
}

export function setLayout(
  doc: Y.Doc,
  id: string,
  x: number,
  y: number,
  origin?: unknown,
) {
  doc.transact(() => {
    const m = roots(doc).layout.get(id);
    if (m) {
      m.set("x", x);
      m.set("y", y);
    } else roots(doc).layout.set(id, fieldMap({ x, y, name: "" }));
  }, origin);
}

export function setSetting(
  doc: Y.Doc,
  key: string,
  value: Json,
  origin?: unknown,
) {
  doc.transact(() => roots(doc).settings.set(key, value), origin);
}

export function setName(doc: Y.Doc, name: string, origin?: unknown) {
  doc.transact(() => roots(doc).meta.set("name", name), origin);
}

// ---- materialisation ---------------------------------------------------------------------

const plain = (m: Y.Map<Json>): Obj =>
  Object.fromEntries(
    [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
  ) as Obj;

/**
 * Deterministic projection of the draft. Edges whose endpoint no longer exists are omitted,
 * duplicate ids in the order arrays are collapsed, entries missing from the order arrays are
 * appended in key order. The result is NOT validated: callers run the contract parser.
 */
export function materialize(doc: Y.Doc): Materialized | null {
  if (isEmpty(doc)) return null;
  const r = roots(doc);
  const kind = (r.meta.get("kind") === 2 ? 2 : 1) as Kind;
  const seen = new Set<string>();
  const nodeIds = [
    ...r.nodeOrder.toArray(),
    ...[...r.nodes.keys()].sort(),
  ].filter((id) => {
    if (seen.has(id) || !r.nodes.has(id)) return false;
    seen.add(id);
    return true;
  });
  const nodes = nodeIds.map((id) => plain(r.nodes.get(id)!));
  const seenE = new Set<string>();
  const edges = [...r.edgeOrder.toArray(), ...[...r.edges.keys()].sort()]
    .filter((k) => {
      if (seenE.has(k) || !r.edges.has(k)) return false;
      seenE.add(k);
      const e = r.edges.get(k)!;
      return seen.has(String(e.get("from"))) && seen.has(String(e.get("to")));
    })
    .map((k) => plain(r.edges.get(k)!));
  const settings = Object.fromEntries(
    [...r.settings.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
  ) as Obj;
  const model: Obj = {};
  const arch: Obj = {};
  for (const [k, v] of Object.entries(settings)) {
    if (kind === 1 && k.startsWith("architecture.")) arch[k.slice(13)] = v;
    else model[k] = v;
  }
  if (kind === 1) model["architecture"] = { ...arch, nodes, edges };
  else {
    model["nodes"] = nodes;
    model["edges"] = edges;
  }
  const editor = Object.fromEntries([...r.editor.entries()]) as Editor;
  editor["layout"] = nodeIds
    .filter((id) => r.layout.has(id))
    .map((id) => ({ id, ...plain(r.layout.get(id)!) }));
  return { kind, model, editor, name: String(r.meta.get("name") ?? "") };
}

/** Stable text for comparing a draft with a stored version in the browser. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Obj).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
}

// ---- untrusted-update checks --------------------------------------------------------------

export type Check = { ok: true } | { ok: false; reason: string };
const fail = (reason: string): Check => ({ ok: false, reason });
const jsonSize = (v: unknown) =>
  new TextEncoder().encode(JSON.stringify(v) ?? "null").length;

/**
 * Structural limits for a document that has absorbed an untrusted update. It checks shape and
 * size only; semantic validity is deliberately not required of drafts.
 */
export function checkStructure(doc: Y.Doc): Check {
  for (const name of doc.share.keys())
    if (!(ROOTS as readonly string[]).includes(name))
      return fail("unexpected root " + name);
  const r = roots(doc);
  const bad = (m: Y.Map<unknown>, keysAreIds: boolean) => {
    for (const [k, v] of m.entries()) {
      if (k.length > LIMITS.keyLength || (keysAreIds && !KEY.test(k)))
        return "invalid key";
      if (v instanceof Y.AbstractType) return "nested shared type";
      if (jsonSize(v) > LIMITS.valueBytes) return "value too large";
    }
    return null;
  };
  if (r.nodes.size > LIMITS.nodes) return fail("too many nodes");
  if (r.edges.size > LIMITS.edges) return fail("too many edges");
  if (
    r.nodeOrder.length > LIMITS.nodes * 4 ||
    r.edgeOrder.length > LIMITS.edges * 4
  )
    return fail("order list too long");
  for (const [m, keyed] of [
    [r.meta, false],
    [r.settings, false],
    [r.editor, false],
  ] as const) {
    const why = bad(m as Y.Map<unknown>, keyed);
    if (why) return fail(why);
  }
  for (const [name, group] of [
    ["nodes", r.nodes],
    ["edges", r.edges],
    ["layout", r.layout],
  ] as const) {
    for (const [k, v] of group.entries()) {
      if (!KEY.test(k)) return fail(`invalid ${name} key`);
      if (!(v instanceof Y.Map)) return fail(`${name} entry is not a map`);
      if (v.size > LIMITS.fieldsPerNode) return fail("too many fields");
      const why = bad(v as Y.Map<unknown>, false);
      if (why) return fail(why);
    }
  }
  for (const arr of [r.nodeOrder, r.edgeOrder])
    for (const id of arr.toArray())
      if (typeof id !== "string" || id.length > LIMITS.keyLength)
        return fail("invalid order entry");
  if (Y.encodeStateAsUpdate(doc).byteLength > LIMITS.docBytes)
    return fail("document too large");
  return { ok: true };
}
