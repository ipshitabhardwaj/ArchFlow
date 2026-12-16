import { scenario } from "@archflow/contracts";
import { defaults, snapshot, type Options } from "./model";
import { sweep, type Range } from "./sweep";
export const demos = [
  ["Horizontal scaling", 1, "router.instances", "1,2,4", "rate", "150,400,750"],
  ["Database capacity", 2, "store.slots", "1,2,4,8"],
  ["Cache locality", 3, "items.capacity", "5,80", "skew", "1,4"],
  ["Stampede", 4, "items.coalesce", "0,1"],
  ["Retry pressure", 8, "retry limit", "0,1,2"],
  ["Async dispatch", 6, "send.slots", "2,16", "mail.capacity", "10,100"],
  ["Commerce", 12, "send.slots", "2,16", "store.slots", "2,8"],
  ["Traffic envelope", 2, "rate", "50,125,175,250"],
] as const;
export function demo(i: number, project = "Examples") {
  const [name, index, x, v, y, w] = demos[i]!;
  const m = scenario(index);
  if (i !== 3) m.workload.segments[0]!.kind = "poisson";
  const o: Options = {
    ...defaults,
    project,
    name,
    slo: { success: 0.95, p95: 150, ...(i === 5 ? { job: 250 } : {}) },
    cost:
      i === 6 ? { instance: 2, slot: 1, sql: 2, key: 0.01, worker: 0.5 } : null,
  };
  const ranges: Range[] = [{ axis: x, text: v, mode: "list" }];
  if (y && w) ranges.push({ axis: y, text: w, mode: "list" });
  return sweep(snapshot(m, o), ranges);
}
