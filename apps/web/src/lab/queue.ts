import { frozen, type Rep, type Trial, type Status } from "./model";
export class Pool {
  private pending: Trial[] = [];
  private active = new Map<string, { t: Trial; w: Worker }>();
  private cap = 1;
  constructor(
    private update: (t: Trial) => void,
    private create = () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  ) {}
  set limit(v: number) {
    if (!Number.isInteger(v) || v < 1 || v > 3)
      throw Error("Invalid worker bound");
    this.cap = v;
    this.pump();
  }
  add(batch: Trial[]) {
    if (this.pending.length + this.active.size + batch.length > 96)
      throw Error("Queue full");
    this.pending.push(...batch);
    this.pump();
  }
  private stop(t: Trial, status: Status, error = "") {
    this.active.get(t.id)?.w.terminate();
    this.active.delete(t.id);
    this.update(frozen({ ...t, status, error }));
    this.pump();
  }
  private pump() {
    while (this.pending.length && this.active.size < this.cap) {
      const t = { ...this.pending.shift()!, status: "running" as Status };
      try {
        const w = this.create();
        this.active.set(t.id, { t, w });
        this.update({ ...t });
        w.onerror = (e) => {
          if (this.active.get(t.id)?.w === w) this.stop(t, "failed", e.message);
        };
        w.onmessageerror = () => {
          if (this.active.get(t.id)?.w === w)
            this.stop(t, "failed", "Worker decoding failed");
        };
        w.onmessage = ({
          data,
        }: {
          data: { id: string; rep?: Rep; error?: string };
        }) => {
          if (this.active.get(t.id)?.w !== w || data.id !== t.id) return;
          const r = data.rep;
          if (!r || r.seed !== t.spec.seeds[t.reps.length]) {
            this.stop(t, "failed", data.error ?? "Invalid seed sequence");
            return;
          }
          t.reps = [...t.reps, frozen(r)];
          if (t.reps.length === t.spec.seeds.length)
            this.stop(
              t,
              t.reps.some((x) => x.status === "failed")
                ? "failed"
                : t.reps.some((x) => x.status === "limited")
                  ? "limited"
                  : "completed",
            );
          else this.update({ ...t });
        };
        w.postMessage(t);
      } catch (e) {
        this.stop(t, "failed", String(e));
      }
    }
  }
  cancel(id?: string) {
    const match = (t: Trial) => !id || id === t.id;
    const removed = this.pending.filter(match);
    this.pending = this.pending.filter((t) => !match(t));
    for (const t of removed) this.update(frozen({ ...t, status: "cancelled" }));
    for (const { t } of [...this.active.values()])
      if (match(t)) this.stop(t, "cancelled");
  }
  dispose() {
    this.pending = [];
    for (const { w } of this.active.values()) w.terminate();
    this.active.clear();
  }
}
