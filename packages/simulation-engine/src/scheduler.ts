import type { ScheduledEvent } from "@archflow/contracts";
const earlier = (a: ScheduledEvent, b: ScheduledEvent) =>
  a.atMs < b.atMs || (a.atMs === b.atMs && a.sequence < b.sequence);
export function advanceTime(now: number, delay: number) {
  const at = now + delay;
  if (!Number.isFinite(at) || delay < 0 || (delay > 0 && at === now))
    throw new Error("Invalid or unrepresentable time increment");
  return at;
}
export class Scheduler {
  private heap: ScheduledEvent[] = [];
  private sequence = 0;
  private clock = 0;
  peak = 0;
  constructor(readonly limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100001)
      throw new RangeError("Invalid pending limit");
  }
  get now() {
    return this.clock;
  }
  get size() {
    return this.heap.length;
  }
  peek() {
    return this.heap[0];
  }
  schedule(
    kind: ScheduledEvent["kind"],
    atMs: number,
    requestId: number,
    nodeId: string,
  ) {
    if (!Number.isFinite(atMs) || atMs < this.clock)
      throw new RangeError("Invalid timestamp");
    if (this.size >= this.limit) throw new RangeError("Heap full");
    const event = { kind, atMs, requestId, nodeId, sequence: this.sequence++ };
    let i = this.size;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!earlier(event, this.heap[parent]!)) break;
      this.heap[i] = this.heap[parent]!;
      i = parent;
    }
    this.heap[i] = event;
    this.peak = Math.max(this.peak, this.size);
  }
  pop() {
    const event = this.peek();
    if (!event) return undefined;
    const tail = this.heap.pop()!;
    if (this.size) {
      let i = 0;
      while (2 * i + 1 < this.size) {
        let child = 2 * i + 1;
        if (
          child + 1 < this.size &&
          earlier(this.heap[child + 1]!, this.heap[child]!)
        )
          child++;
        if (!earlier(this.heap[child]!, tail)) break;
        this.heap[i] = this.heap[child]!;
        i = child;
      }
      this.heap[i] = tail;
    }
    this.clock = event.atMs;
    return event;
  }
}
