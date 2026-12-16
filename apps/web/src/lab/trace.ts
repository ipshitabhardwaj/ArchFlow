import type { Row } from "./model";
export function roots(rows: Row[], filter: string, threshold: number) {
  const groups = new Map<number, Row[]>();
  for (const row of rows) {
    if (!groups.has(row.root)) groups.set(row.root, []);
    groups.get(row.root)!.push(row);
  }
  return Array.from(groups, ([id, events]) => {
    const terminal = events.find((r) => r.event.startsWith("logical "));
    const elapsed = terminal ? terminal.at - events[0]!.at : null;
    return {
      id,
      events,
      outcome: terminal?.event.slice(8) ?? "partial",
      elapsed,
    };
  }).filter(
    (x) =>
      filter === "all" ||
      (filter === "slow"
        ? x.elapsed != null && x.elapsed >= threshold
        : x.outcome === filter),
  );
}
