/**
 * Architecture and configuration diff between two frozen experiment specs.
 * Pure and read-only: it flattens both JSON documents to dotted paths (array items are
 * keyed by `id`, or by `from→to:port` for links) and lists every path whose value differs.
 */
export type Change = {
  path: string;
  from: string | null;
  to: string | null;
  kind: "added" | "removed" | "changed";
};

function key(v: unknown, i: number): string {
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.id === "string") return o.id;
    if (typeof o.from === "string" && typeof o.to === "string")
      return (
        o.from + "→" + o.to + (typeof o.port === "string" ? ":" + o.port : "")
      );
  }
  return String(i);
}

export function flatten(
  value: unknown,
  path = "",
  out = new Map<string, string>(),
) {
  if (Array.isArray(value)) {
    if (!value.length && path) out.set(path, "[]");
    value.forEach((v, i) =>
      flatten(v, path ? path + "." + key(v, i) : key(v, i), out),
    );
  } else if (value && typeof value === "object") {
    const e = Object.entries(value as Record<string, unknown>);
    if (!e.length && path) out.set(path, "{}");
    for (const [k, v] of e)
      if (v !== undefined) flatten(v, path ? path + "." + k : k, out);
  } else out.set(path, JSON.stringify(value));
  return out;
}

export function diff(a: unknown, b: unknown): Change[] {
  const x = flatten(a),
    y = flatten(b);
  const out: Change[] = [];
  for (const [path, from] of x) {
    const to = y.get(path);
    if (to === undefined) out.push({ path, from, to: null, kind: "removed" });
    else if (to !== from) out.push({ path, from, to, kind: "changed" });
  }
  for (const [path, to] of y)
    if (!x.has(path)) out.push({ path, from: null, to, kind: "added" });
  return out.sort((p, q) => p.path.localeCompare(q.path));
}
