import type { GraphNode, Link } from "@archflow/contracts";
import { streamSeed, type Stream } from "./random.js";
import { ratio } from "./metrics.js";
export class Router {
  private index = 0;
  private held = new Map<string, number>();
  private ring: { at: number; link: Link }[] = [];
  constructor(
    readonly links: Link[],
    private policy: Extract<GraphNode, { policy: string }>["policy"],
  ) {
    if (policy === "hash") {
      for (const link of links)
        for (let i = 0; i < 128; i++)
          this.ring.push({ at: hash(i + "/" + link.to), link });
      this.ring.sort((a, b) => a.at - b.at);
    }
  }
  take(key: number, rng: Stream, edges = this.links) {
    const load = (e: Link) => this.held.get(e.to) ?? 0;
    let e = edges[0]!;
    switch (this.policy) {
      case "roundRobin":
        e = edges[this.index++ % edges.length]!;
        break;
      case "weighted": {
        let k = this.index++ % edges.reduce((v, x) => v + x.weight, 0);
        e = edges.find((x) => (k -= x.weight) < 0)!;
        break;
      }
      case "random":
        e = edges[Math.floor(rng.uniform() * edges.length)]!;
        break;
      case "leastActive":
        e = edges.reduce((a, b) => (load(a) <= load(b) ? a : b));
        break;
      case "hash": {
        const h = hash(String(key));
        let l = 0,
          r = this.ring.length;
        while (l < r) {
          const m = (l + r) >> 1;
          if (this.ring[m]!.at < h) l = m + 1;
          else r = m;
        }
        while (!edges.includes(this.ring[l % this.ring.length]!.link)) l++;
        e = this.ring[l % this.ring.length]!.link;
      }
    }
    this.held.set(e.to, load(e) + 1);
    return e;
  }
  release(e: Link) {
    const v = this.held.get(e.to);
    if (!v) throw Error("Unowned route");
    this.held.set(e.to, v - 1);
  }
  outstanding() {
    return Object.fromEntries(this.held);
  }
}
function hash(s: string) {
  let x = streamSeed(s);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
export class Gauge {
  active = 0;
  fifo = new Map<number, { at: number; start: () => void }>();
  private busy = 0;
  private idle = 0;
  private area = 0;
  constructor(
    public slots: number,
    private last: number,
  ) {}
  integrate(t: number) {
    if (t < this.last) return;
    const d = t - this.last;
    this.busy += d * this.active;
    this.idle += d * (this.slots - this.active);
    this.area += d * this.fifo.size;
    this.last = t;
  }
  report(t: number, elapsed: number) {
    const d = Math.max(0, t - this.last),
      b = this.busy + this.active * d;
    return {
      active: this.active,
      slots: this.slots,
      queued: this.fifo.size,
      oldestMs: this.fifo.size ? t - this.fifo.values().next().value!.at : null,
      utilization:
        this.slots || b || this.idle
          ? ratio(b, b + this.idle + d * (this.slots - this.active))
          : null,
      meanDepth: ratio(this.area + d * this.fifo.size, elapsed),
    };
  }
}
