export * from "./distributed.js";
export * from "./chaos.js";
export * from "./scenarios.js";
import {
  architectureSchema,
  workloadSchema,
  manifestSchema,
  type Architecture,
  type Workload,
  type Manifest,
} from "./schema.js";
export * from "./schema.js";
export type * from "./events.js";

export const MAX_BYTES = 262144;

function decode(input: string): unknown {
  if (
    typeof input !== "string" ||
    input.length > MAX_BYTES ||
    new TextEncoder().encode(input).length > MAX_BYTES
  )
    throw new Error("Expected JSON text within 256 KiB");
  return JSON.parse(input) as unknown;
}

function checkGraph({ nodes, edges }: Architecture): string {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (byId.size !== nodes.length) throw new Error("Duplicate node ID");
  const sources = nodes.filter((node) => node.kind === "client");
  const source = sources[0];
  if (!source || sources.length !== 1)
    throw new Error("Expected exactly one client");
  const next = new Map<string, string>();
  const targets = new Set<string>();
  for (const { from, to } of edges) {
    if (!byId.has(from) || !byId.has(to))
      throw new Error("Unknown edge endpoint");
    if (to === source.id) throw new Error("Client cannot receive traffic");
    if (next.has(from) || targets.has(to))
      throw new Error("Branch, merge or duplicate edge");
    next.set(from, to);
    targets.add(to);
  }
  // Check disconnected cycles too. Finished paths never need a second traversal.
  const visited = new Set<string>();
  for (const id of byId.keys()) {
    let current: string | undefined = id;
    const path = new Set<string>();
    while (current !== undefined && !visited.has(current)) {
      if (path.has(current)) throw new Error("Routing cycle");
      path.add(current);
      current = next.get(current);
    }
    for (const step of path) visited.add(step);
  }
  const unreachable = nodes.find(
    (node) => node !== source && !targets.has(node.id),
  );
  if (unreachable) throw new Error("Unreachable node: " + unreachable.id);
  return source.id;
}

function checkWindow(workload: Workload) {
  if (workload.warmupMs >= workload.durationMs)
    throw new Error("Warm-up must end before horizon");
}

export function parseArchitecture(input: string): Architecture {
  const model = architectureSchema.parse(decode(input));
  checkGraph(model);
  return model;
}
export function parseWorkload(input: string): Workload {
  const workload = workloadSchema.parse(decode(input));
  checkWindow(workload);
  return workload;
}

type Frozen<T> = T extends object
  ? { readonly [K in keyof T]: Frozen<T[K]> }
  : T;
function freeze<T>(value: T): Frozen<T> {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value as Frozen<T>;
}
export type Snapshot = Frozen<Manifest>;
export function parseManifest(input: string): Snapshot {
  const manifest = manifestSchema.parse(decode(input));
  const { architecture, workload, limits } = manifest;
  if (checkGraph(architecture) !== workload.source)
    throw new Error("Workload source must match client");
  checkWindow(workload);
  // Admission policy based on offered arrivals only. All events still need runtime caps.
  if (workload.ratePerSecond * workload.durationMs > limits.maxEvents * 1000)
    throw new Error("Nominal arrival count exceeds event budget");
  return freeze(manifest);
}
