import type { Snapshot } from "@archflow/contracts";
export function streamSeed(key: string) {
  // All characters allowed by the ID and stream key grammar are ASCII.
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++)
    hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return hash >>> 0;
}
export class Stream {
  constructor(private state: number) {}
  uniform() {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  }
  exponential(mean: number) {
    if (!(mean > 0 && Number.isFinite(mean)))
      throw new RangeError("Expected positive finite mean");
    const value = -mean * Math.log1p(-this.uniform());
    if (!(value > 0 && Number.isFinite(value)))
      throw new RangeError("Invalid exponential sample");
    return value;
  }
}
export function streams(m: Snapshot) {
  const seen = new Set<number>();
  const result = new Map<string, Stream>();
  for (const node of m.architecture.nodes) {
    const state = streamSeed(
      [m.seed, node.kind === "client" ? "arrival" : "service", node.id].join(
        "/",
      ),
    );
    if (seen.has(state)) throw new Error("Stream collision");
    seen.add(state);
    result.set(node.id, new Stream(state));
  }
  return result;
}
