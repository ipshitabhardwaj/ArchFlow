import { labels, type Key, type Trial } from "./model";
// Two-sided t(.975), df 1..29. Seed count capped at 30.
const critical = [
  0, 12.706205, 4.302653, 3.182446, 2.776445, 2.570582, 2.446912, 2.364624,
  2.306004, 2.262157, 2.228139, 2.200985, 2.178813, 2.160369, 2.144787, 2.13145,
  2.119905, 2.109816, 2.100922, 2.093024, 2.085963, 2.079614, 2.073873,
  2.068658, 2.063899, 2.059539, 2.055529, 2.051831, 2.048407, 2.04523,
];
export function stats(values: (number | null)[]) {
  const a = values
      .filter((x): x is number => x != null && Number.isFinite(x))
      .sort((x, y) => x - y),
    n = a.length;
  const avg = n ? a.reduce((s, x) => s + x, 0) / n : null;
  const sd =
    n > 1
      ? Math.sqrt(a.reduce((v, x) => v + (x - avg!) ** 2, 0) / (n - 1))
      : null;
  const hw =
    sd != null && critical[n - 1] != null
      ? (critical[n - 1]! * sd) / Math.sqrt(n)
      : null;
  return {
    valid: n,
    mean: avg,
    median: n
      ? (a[Math.floor(n / 2)]! + a[Math.floor((n - 1) / 2)]!) / 2
      : null,
    sd,
    min: a[0] ?? null,
    max: a.at(-1) ?? null,
    ci: hw == null ? null : [avg! - hw, avg! + hw],
  };
}
export function summary(t: Trial, k: Key) {
  return stats(
    t.reps.map((r) => (r.status === "completed" ? r.metrics[k] : null)),
  );
}
export const keys = Object.keys(labels) as Key[];
export function comparable(a: Trial, b: Trial) {
  const signature = (t: Trial) => {
    const m = t.spec.manifest;
    return JSON.stringify([
      t.spec.engine,
      t.spec.chaos?.recovery,
      m.workload,
      m.version === 2
        ? m.nodes.find((n) => n.kind === "source")?.id
        : m.workload.source,
    ]);
  };
  return signature(a) === signature(b);
}
export function change(base: number | null, target: number | null) {
  const delta = base === null || target === null ? null : target - base;
  return {
    delta,
    percent: base && delta != null ? (100 * delta) / base : null,
  };
}
export function compare(a: Trial, b: Trial, k: Key) {
  const left = summary(a, k),
    right = summary(b, k);
  const valid =
    comparable(a, b) &&
    a.status === "completed" &&
    b.status === "completed" &&
    left.valid === a.spec.seeds.length &&
    right.valid === b.spec.seeds.length &&
    (k !== "scaledCost" ||
      a.spec.chaos?.scale?.unitCost === b.spec.chaos?.scale?.unitCost) &&
    (k !== "cost" ||
      JSON.stringify(a.spec.cost) === JSON.stringify(b.spec.cost));
  const pairs = valid
    ? b.reps.map((r) => {
        const x = a.reps.find((v) => v.seed === r.seed);
        return x ? r.metrics[k]! - x.metrics[k]! : null;
      })
    : [];
  return {
    ...change(valid ? left.mean : null, right.mean),
    paired: stats(pairs),
  };
}
