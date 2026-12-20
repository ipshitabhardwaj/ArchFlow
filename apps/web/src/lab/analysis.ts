import { summary, comparable } from "./stats";
import { variant, targets } from "./sweep";
import { type Trial, type Key, type Rep, type Options } from "./model";
export function assess(slo: Options["slo"], r: Rep) {
  if (r.status !== "completed")
    return r.status === "limited" ? "limited" : "incomplete";
  let missing = false;
  for (const [k, target] of Object.entries(slo)) {
    if (target == null) continue;
    const x = r.metrics[k as Key];
    if (x == null || !Number.isFinite(x)) missing = true;
    else if (
      k === "throughput" || k === "success"
        ? x < target || (k === "success" && x === 0)
        : x > target
    )
      return "fail";
  }
  return missing ? "insufficient" : "pass";
}
export function verdict(t: Trial) {
  if (
    t.status !== "completed" ||
    !t.reps.length ||
    t.reps.length !== t.spec.seeds.length
  )
    return t.status === "limited" ? "limited" : "incomplete";
  const a = t.reps.map((r) => assess(t.spec.slo, r));
  return (
    (["limited", "incomplete", "fail", "insufficient"] as const).find((x) =>
      a.includes(x),
    ) ?? "pass"
  );
}
export function capacity(list: Trial[]) {
  const groups = new Map<string, Trial[]>();
  for (const t of list) {
    const s = t.spec,
      m = s.manifest;
    if (!targets(m).includes("rate")) continue;
    const key = JSON.stringify([
      variant(m, [{ axis: "rate", value: 1 }]),
      s.engine,
      s.chaos,
      s.seeds,
      s.slo,
    ]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  return [...groups.values()].map((group) => {
    const points = group
      .map((t) => {
        const m = t.spec.manifest;
        return {
          id: t.id,
          load:
            m.version === 1
              ? m.workload.ratePerSecond
              : m.workload.segments[0]!.rate,
          status: verdict(t),
          throughput: summary(t, "throughput").mean,
          p95: summary(t, "p95").mean,
          depth: summary(t, "depth").mean,
          rejection: summary(t, "rejection").mean,
          busy: summary(t, "busy").mean,
        };
      })
      .sort((a, b) => a.load - b.load);
    const highest =
        points.filter((p) => p.status === "pass").at(-1)?.load ?? null,
      firstFail = points.find((p) => p.status === "fail")?.load ?? null;
    return {
      points,
      highest,
      firstFail,
      next:
        highest == null
          ? null
          : (points.find((p) => p.load > highest)?.load ?? null),
      reversal: highest != null && firstFail != null && highest > firstFail,
      onset: points.find((p) => (p.rejection ?? 0) > 0)?.load ?? null,
    };
  });
}
export function pareto(list: Trial[], min: Key, max: Key) {
  const a = list[0];
  if (
    !a ||
    min === max ||
    list.some(
      (t) =>
        !comparable(a, t) ||
        ([min, max].includes("scaledCost") &&
          a.spec.chaos?.scale?.unitCost !== t.spec.chaos?.scale?.unitCost) ||
        ([min, max].includes("cost") &&
          JSON.stringify(t.spec.cost) !== JSON.stringify(a.spec.cost)),
    )
  )
    return null;
  const points = list.flatMap((t) => {
    const x = summary(t, min),
      y = summary(t, max);
    return t.status === "completed" &&
      x.valid === t.spec.seeds.length &&
      y.valid === x.valid &&
      x.mean != null &&
      y.mean != null
      ? [{ id: t.id, x: x.mean, y: y.mean }]
      : [];
  });
  return points.map((p) => ({
    ...p,
    front: !points.some(
      (q) => q.x <= p.x && q.y >= p.y && (q.x < p.x || q.y > p.y),
    ),
  }));
}
