export function counts() {
  return { generated: 0, completed: 0, dropped: 0, failed: 0, cancelled: 0 };
}
export function ratio(x: number, n: number) {
  const value = x / n;
  return Number.isFinite(value) ? value : null;
}
export class Latencies {
  private values: number[] = [];
  private sum = 0;
  get size() {
    return this.values.length;
  }
  add(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) throw new Error("Invalid latency");
    this.values.push(ms);
    this.sum += ms;
  }
  summary() {
    const sorted = Float64Array.from(this.values).sort();
    const rank = (p: number) =>
      sorted[Math.ceil((p * sorted.length) / 100) - 1] ?? null;
    return {
      meanMs: ratio(this.sum, this.size),
      p50Ms: rank(50),
      p95Ms: rank(95),
      p99Ms: rank(99),
      maxMs: rank(100),
    };
  }
}
export function visits() {
  return {
    arrivals: 0,
    admissions: 0,
    rejections: 0,
    completions: 0,
    starts: 0,
    queued: 0,
    waitMs: 0,
    serviceMs: 0,
  };
}
export function averages(v: ReturnType<typeof visits>) {
  return {
    meanWaitMs: ratio(v.waitMs, v.starts),
    meanServiceMs: ratio(v.serviceMs, v.completions),
    probabilityWait: ratio(v.queued, v.admissions),
  };
}
