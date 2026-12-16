import {
  limits,
  snapshot,
  optionsOf,
  type Model,
  type Spec,
  type Point,
} from "./model";
export type Range = { axis: string; mode: string; text: string };
export function values({ mode, text }: Range) {
  const nums = text.split(",").map((v) => (v.trim() ? Number(v) : NaN));
  if (!nums.every(Number.isFinite) || nums.length > limits.points)
    throw Error("Provide 1–24 finite values");
  if (mode === "list") {
    if (new Set(nums).size !== nums.length) throw Error("Duplicate value");
    return nums;
  }
  const [a, b, n] = nums as [number, number, number];
  if (
    nums.length !== 3 ||
    !Number.isInteger(n) ||
    n < 2 ||
    n > limits.points ||
    a >= b ||
    (mode === "log" && a <= 0)
  )
    throw Error("Enter start, end, count for increasing ranges");
  const result = Array.from({ length: n }, (_, i) =>
    i === 0
      ? a
      : i === n - 1
        ? b
        : mode === "log"
          ? a * (b / a) ** (i / (n - 1))
          : a + ((b - a) * i) / (n - 1),
  );
  if (new Set(result).size !== n) throw Error("Indistinguishable points");
  return result;
}
export function targets(m: Model) {
  const names: string[] = [];
  if (
    m.version === 1 ||
    (m.workload.segments.length === 1 &&
      ["constant", "poisson"].includes(m.workload.segments[0]!.kind))
  )
    names.push("rate");
  if (m.version === 2) names.push("skew", "retry limit");
  for (const n of m.version === 1 ? m.architecture.nodes : m.nodes) {
    for (const f of [
      "slots",
      "waiting",
      "workers",
      "connections",
      "queueCapacity",
      "capacity",
      "ttl",
      "coalesce",
      "retries",
      "refill",
      "burst",
    ])
      if (f in n) names.push(n.id + "." + f);
    if (
      n.kind === "balance" &&
      m.version === 2 &&
      m.edges
        .filter((e) => e.from === n.id)
        .every(
          (e) =>
            m.nodes.some((a) => a.kind === "app" && a.id === e.to) &&
            m.edges.filter((x) => x.to === e.to).length === 1,
        )
    )
      names.push(n.id + ".instances");
  }
  return names;
}
export function variant(input: Model, points: Point[]) {
  const m = structuredClone(input);
  for (const { axis, value } of points) {
    if (!targets(m).includes(axis))
      throw Error("Unsupported parameter " + axis);
    if (axis === "rate") {
      if (m.version === 1) m.workload.ratePerSecond = value;
      else m.workload.segments[0]!.rate = value;
      continue;
    }
    if (axis === "skew" && m.version === 2) {
      m.workload.skew = value;
      continue;
    }
    if (axis === "retry limit" && m.version === 2) {
      m.retry.retries = value;
      continue;
    }
    const cut = axis.lastIndexOf("."),
      id = axis.slice(0, cut),
      field = axis.slice(cut + 1);
    if (field === "instances" && m.version === 2) {
      if (!Number.isInteger(value) || value < 1 || value > 8)
        throw Error("Use 1–8 backends");
      const links = m.edges.filter((e) => e.from === id),
        first = links[0]!,
        base = m.nodes.find((n) => n.id === first.to)!;
      const remove = links.slice(value).map((e) => e.to);
      m.nodes = m.nodes.filter((n) => !remove.includes(n.id));
      m.edges = m.edges.filter(
        (e) => !remove.includes(e.to) && !remove.includes(e.from),
      );
      for (let j = links.length; j < value; j++) {
        const to = id + "_copy" + j;
        m.nodes.push({ ...base, id: to });
        m.edges.push(
          { ...first, to },
          ...m.edges
            .filter((e) => e.from === base.id)
            .map((e) => ({ ...e, from: to })),
        );
      }
      continue;
    }
    const n = (m.version === 1 ? m.architecture.nodes : m.nodes).find(
      (n) => n.id === id,
    )!;
    if (field === "coalesce" && ![0, 1].includes(value))
      throw Error("Use 0 off or 1 on");
    Object.assign(n, { [field]: field === "coalesce" ? !!value : value });
  }
  return m;
}
export function sweep(s: Spec, axes: Range[]) {
  if (axes.length > 2 || new Set(axes.map((x) => x.axis)).size !== axes.length)
    throw Error("Select up to two distinct parameters");
  if (
    axes.some((x) => x.axis.endsWith(".instances")) &&
    axes.some((x) => x.axis.endsWith(".slots") || x.axis.endsWith(".waiting"))
  )
    throw Error("Resize pools separately from backend slot or waiting changes");
  let grid: Point[][] = [[]];
  for (const a of axes)
    grid = grid.flatMap((row) =>
      values(a).map((value) => [...row, { axis: a.axis, value }]),
    );
  if (grid.length > limits.points || grid.length * s.seeds.length > limits.runs)
    throw Error("Maximum 24 points and 96 runs per submission");
  return grid.map((row) =>
    snapshot(variant(s.manifest, row), optionsOf(s), row),
  );
}
