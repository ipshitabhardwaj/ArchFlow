import {
  architectureSchema,
  manifestSchema,
  parseManifest,
  MAX_BYTES,
  type Manifest,
  type Component,
} from "@archflow/contracts";
import { z } from "zod";
import standard from "../../../examples/manifest.json";
import overload from "../../../examples/overload.json";
export type Kind = Component["kind"];
export const roles = {
  client: "Traffic source",
  app: "Application server",
  sql: "SQL database",
};
export const scenarios = [
  [
    "Standard workload",
    "Four workers and two SQL connections at 120 requests/s.",
  ],
  ["Database overload", "Triple the incoming traffic to test SQL saturation."],
  [
    "Expanded SQL pool",
    "Keep overload traffic and seed, increase the pool to eight.",
  ],
  [
    "Application bottleneck",
    "One 20 ms application worker under the standard traffic.",
  ],
  [
    "Balanced pipeline",
    "Two service tiers and a larger database pool at 120 requests/s.",
  ],
] as const;
const visual = z.strictObject({
  id: z.string().max(64),
  name: z.string().trim().min(1).max(64),
  x: z.number().min(-1e6).max(1e6),
  y: z.number().min(-1e6).max(1e6),
});
const draft = manifestSchema.extend({
  architecture: architectureSchema.extend({
    nodes: z.array(architectureSchema.shape.nodes.element).max(256),
  }),
});
const schema = z.strictObject({
  editorVersion: z.literal(1),
  name: z.string().trim().min(1).max(80),
  model: draft,
  layout: z.array(visual).max(256),
  traceLimit: z.int().min(0).max(256),
  traceStart: z.enum(["startup", "measurement"]),
  minimap: z.boolean(),
});
export type Document = z.infer<typeof schema>;
export type Point = { x: number; y: number };
export function wrap(model: Manifest, name: string): Document {
  let next = model.workload.source;
  const order: string[] = [];
  while (next && !order.includes(next)) {
    order.push(next);
    next = model.architecture.edges.find((e) => e.from === next)?.to ?? "";
  }
  return {
    editorVersion: 1,
    name,
    model,
    layout: model.architecture.nodes.map((n) => ({
      id: n.id,
      x: order.indexOf(n.id) * 290,
      y: 0,
      name: roles[n.kind],
    })),
    traceLimit: 32,
    traceStart: "measurement",
    minimap: true,
  };
}
export function example(i: number) {
  const m = structuredClone(
    i === 1 || i === 2 ? overload : standard,
  ) as Manifest;
  const { nodes, edges } = m.architecture;
  const app = nodes[1]!,
    sql = nodes[2]!;
  if (app.kind !== "app" || sql.kind !== "sql")
    throw Error("Invalid built-in model");
  if (i === 2 || i === 4) sql.connections = 8;
  if (i === 3) {
    app.workers = 1;
    app.service = { kind: "fixed", ms: 20 };
  }
  if (i === 4) {
    nodes.splice(2, 0, {
      ...app,
      id: "checkout",
      service: { kind: "exponential", meanMs: 5 },
    });
    edges[1]!.to = "checkout";
    edges.push({ kind: "request", from: "checkout", to: "orders", delayMs: 1 });
  }
  const doc = wrap(m, scenarios[i]![0]);
  if (i === 4) doc.layout[2]!.name = "Checkout service";
  return doc;
}
export function empty() {
  const d = example(0);
  d.name = "Untitled project";
  d.layout = [];
  d.model.architecture.nodes = [];
  d.model.architecture.edges = [];
  return d;
}
export function validate(d: Document) {
  const { nodes, edges } = d.model.architecture;
  const issues: { id?: string; text: string }[] = [];
  const sources = nodes.filter((n) => n.kind === "client");
  if (sources.length !== 1)
    issues.push({ text: "Add exactly one traffic source." });
  if (!nodes.some((n) => n.kind !== "client"))
    issues.push({ text: "Add a server or SQL database." });
  for (const n of nodes)
    if (n.kind !== "client" && !edges.some((e) => e.to === n.id))
      issues.push({
        id: n.id,
        text: "Connect an input to " + label(d, n.id) + ".",
      });
  let snapshot;
  try {
    snapshot = parseManifest(JSON.stringify(d.model));
  } catch (e) {
    if (!issues.length)
      issues.push({
        text:
          e instanceof z.ZodError
            ? e.issues
                .map((x) => x.path.join(".") + " · " + x.message)
                .join(" / ")
            : String(e).replace(/^Error: /, ""),
      });
  }
  return { issues, snapshot };
}
export function imported(raw: string): Document {
  if (
    raw.length > MAX_BYTES ||
    new TextEncoder().encode(raw).length > MAX_BYTES
  )
    throw Error("Import limit is 256 KiB.");
  const input: unknown = JSON.parse(raw);
  if (!input || typeof input !== "object" || !("editorVersion" in input)) {
    parseManifest(raw);
    return wrap(manifestSchema.parse(input), "Imported experiment");
  }
  const d = schema.parse(input);
  const { nodes, edges } = d.model.architecture;
  const ids = new Set(nodes.map((n) => n.id));
  if (
    ids.size !== nodes.length ||
    d.layout.length !== ids.size ||
    new Set(d.layout.map((v) => v.id)).size !== ids.size ||
    d.layout.some((v) => !ids.has(v.id))
  )
    throw Error("Duplicate or missing component ID in layout.");
  const clients = nodes.filter((n) => n.kind === "client");
  if (
    clients.length > 1 ||
    clients.some((n) => n.id !== d.model.workload.source)
  )
    throw Error("Traffic source mismatch.");
  d.model.architecture.edges = [];
  for (const e of edges) link(d, e.from, e.to, e.delayMs);
  return d;
}
export function label(d: Document, id: string) {
  return d.layout.find((v) => v.id === id)?.name ?? id;
}
export function add(d: Document, kind: Kind, point: Point, copy?: Component) {
  const a = d.model.architecture;
  if (a.nodes.length >= 256) throw Error("Limit of 256 components reached.");
  if (kind === "client" && a.nodes.some((n) => n.kind === "client"))
    throw Error("Only one traffic source is supported.");
  let seq = 1;
  while (a.nodes.some((n) => n.id === kind + seq)) seq++;
  const id = kind + seq;
  const base = {
    id,
    queueCapacity: 32,
    service: { kind: "fixed" as const, ms: 8 },
  };
  const node: Component = copy
    ? { ...structuredClone(copy), id }
    : kind === "client"
      ? { id, kind }
      : kind === "app"
        ? { ...base, kind, workers: 4 }
        : {
            ...base,
            kind,
            connections: 2,
            service: { kind: "exponential", meanMs: 12 },
          };
  if (kind === "client") d.model.workload.source = id;
  a.nodes.push(node);
  d.layout.push({
    ...point,
    id,
    name: copy
      ? label(d, copy.id).slice(0, 58) + " copy"
      : roles[kind] + (seq > 1 ? " " + seq : ""),
  });
  return id;
}
export function link(d: Document, from: string, to: string, delayMs = 1) {
  const { nodes, edges } = d.model.architecture;
  if (
    !nodes.some((n) => n.id === from) ||
    !nodes.some((n) => n.id === to && n.kind !== "client")
  )
    throw Error("Choose a valid destination other than the source.");
  if (edges.some((e) => e.from === from || e.to === to))
    throw Error(
      "Serial connections only. Delete the existing link to change its endpoint.",
    );
  let cursor: string | undefined = to;
  while (cursor) {
    if (cursor === from) throw Error("A connection cannot create a cycle.");
    cursor = edges.find((e) => e.from === cursor)?.to;
  }
  edges.push({ kind: "request", from, to, delayMs });
}
export function remove(d: Document, ids: string[]) {
  const a = d.model.architecture;
  a.nodes = a.nodes.filter((n) => !ids.includes(n.id));
  a.edges = a.edges.filter(
    (e) => ![e.from, e.to, e.from + ">" + e.to].some((id) => ids.includes(id)),
  );
  d.layout = d.layout.filter((v) => !ids.includes(v.id));
}
export function history(doc: Document) {
  return { past: [] as Document[], doc, future: [] as Document[] };
}
export function revision(
  h: ReturnType<typeof history>,
  action: Document | "undo" | "redo",
) {
  if (action === "undo")
    return h.past.length
      ? {
          past: h.past.slice(0, -1),
          doc: h.past.at(-1)!,
          future: [h.doc, ...h.future],
        }
      : h;
  if (action === "redo")
    return h.future.length
      ? {
          past: [...h.past, h.doc],
          doc: h.future[0]!,
          future: h.future.slice(1),
        }
      : h;
  return JSON.stringify(action) === JSON.stringify(h.doc)
    ? h
    : { past: [...h.past.slice(-49), h.doc], doc: action, future: [] };
}
const prefix = "archflow.v1.";
export function save(store: Storage, id: string, d: Document) {
  const json = JSON.stringify(d);
  if (new TextEncoder().encode(json).length > MAX_BYTES)
    throw Error("Project exceeds 256 KiB.");
  store.setItem(prefix + id, json);
  store.setItem("archflow.current", id);
}
export function restore(store: Storage, id: string) {
  const raw = store.getItem(prefix + id);
  if (!raw) throw Error("Project unavailable.");
  return imported(raw);
}
export function projects(store: Storage) {
  return Object.keys(store)
    .filter((k) => k.startsWith(prefix))
    .flatMap((k) => {
      const id = k.slice(prefix.length);
      try {
        return [{ id, name: restore(store, id).name }];
      } catch {
        return [];
      }
    });
}
export function fmt(x: number | null | undefined, digits = 2) {
  return x == null || !Number.isFinite(x)
    ? "—"
    : x.toLocaleString("en-US", { maximumFractionDigits: digits });
}
