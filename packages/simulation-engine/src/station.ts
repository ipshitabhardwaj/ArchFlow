import type { Component } from "@archflow/contracts";
import type { Stream } from "./random.js";
import { averages, ratio, visits } from "./metrics.js";

export type Stage = Exclude<Component, { kind: "client" }>;
export class Station {
  active = 0;
  private fifo: number[] = [];
  private head = 0;
  private last: number;
  private busyArea = 0;
  private idleArea = 0;
  private queueArea = 0;
  private maximum = 0;
  readonly measured = visits();
  readonly capacity: number;
  constructor(
    readonly node: Stage,
    private stream: Stream,
    warmup: number,
  ) {
    this.capacity = node.kind === "app" ? node.workers : node.connections;
    this.last = warmup;
  }
  get depth() {
    return this.fifo.length - this.head;
  }
  get available() {
    return this.active < this.capacity;
  }
  enqueue(id: number) {
    if (this.depth >= this.node.queueCapacity)
      throw new Error("Queue overflow");
    this.fifo.push(id);
  }
  dequeue() {
    const id = this.fifo[this.head++];
    if (id === undefined) throw new Error("Queue underflow");
    if (this.head >= 64 && this.head * 2 >= this.fifo.length) {
      this.fifo = this.fifo.slice(this.head);
      this.head = 0;
    }
    return id;
  }
  sample() {
    const d = this.node.service;
    return d.kind === "fixed" ? d.ms : this.stream.exponential(d.meanMs);
  }
  integrate(now: number) {
    if (now < this.last) return;
    const dt = now - this.last;
    this.busyArea += this.active * dt;
    this.idleArea += (this.capacity - this.active) * dt;
    this.queueArea += this.depth * dt;
    this.last = now;
    this.maximum = Math.max(this.maximum, this.depth);
  }
  report(now: number, elapsed: number) {
    const tail = Math.max(0, now - this.last);
    const v = this.measured;
    const busy = this.busyArea + this.active * tail;
    // Integrate complementary slot times to avoid rounding above 1 at saturation.
    const idle = this.idleArea + (this.capacity - this.active) * tail;
    const area = this.queueArea + this.depth * tail;
    return {
      id: this.node.id,
      capacity: this.capacity,
      active: this.active,
      depth: this.depth,
      maxDepth: now >= this.last ? Math.max(this.maximum, this.depth) : null,
      utilization: ratio(busy, busy + idle),
      meanDepth: ratio(area, elapsed),
      meanPopulation: ratio(area + busy, elapsed),
      ...v,
      ...averages(v),
    };
  }
}
