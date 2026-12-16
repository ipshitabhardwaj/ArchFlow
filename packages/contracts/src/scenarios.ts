import type { Graph, GraphNode, Link } from "./distributed.js";
export const fixed = (ms: number) => ({ kind: "fixed" as const, ms });
export function component(kind: GraphNode["kind"], id: string): GraphNode {
  const pool = { slots: 2, waiting: 16, service: fixed(8) };
  switch (kind) {
    case "source":
      return { kind, id };
    case "app":
      return { kind, id, ...pool };
    case "external":
      return { kind, id, ...pool, failure: 0.1 };
    case "sql":
      return { kind, id, ...pool, service: fixed(12), write: fixed(20) };
    case "worker":
      return { kind, id, slots: 2, service: fixed(25), failure: 0.2 };
    case "queue":
      return { kind, id, capacity: 40, retries: 2 };
    case "balance":
    case "replicas":
      return { kind, id, policy: "roundRobin" };
    case "cache":
      return {
        kind,
        id,
        capacity: 50,
        hit: 1,
        miss: 2,
        ttl: 2000,
        coalesce: true,
      };
    case "bucket":
      return { kind, id, burst: 10, cost: 1, refill: 80 };
    case "breaker":
      return { kind, id, threshold: 3, cooldown: 200, probes: 1 };
    case "fan":
      return { kind, id, join: "all" };
  }
}
export function wire(
  from: string,
  to: string,
  port: Link["port"] = "next",
): Link {
  return {
    from,
    to,
    port,
    input: port === "job" ? "consume" : "call",
    delay: 0,
    weight: 1,
  };
}
export const cases = [
  "Single instance",
  "Scaled pool",
  "Direct reads",
  "Cached reads",
  "Cold misses",
  "Shared misses",
  "Notifications",
  "No retry",
  "Retry overload",
  "Burst gate",
  "Breaker",
  "Parallel",
  "Commerce",
  "Read replicas",
];
export function scenario(index: number): Graph {
  const g: Graph = {
    version: 2,
    semantics: "distributed-v2",
    seed: 42,
    nodes: [component("source", "web")],
    edges: [],
    workload: {
      duration: 5000,
      warmup: 0,
      keys: 100,
      skew: 2,
      writes: 0,
      segments: [{ at: 0, kind: "constant", rate: 400, end: 800, count: 100 }],
    },
    retry: {
      deadline: 0,
      timeout: 0,
      retries: 0,
      base: 5,
      cap: 100,
      jitter: 0,
      on: ["failure", "timeout", "rejected"],
    },
    limits: {
      events: 2000000,
      pending: 50000,
      operations: 1000000,
      live: 10000,
      samples: 500000,
      traces: 1000,
    },
  };
  function put(
    id: string,
    kind: GraphNode["kind"],
    from: string,
    port: Link["port"] = "next",
  ) {
    const n = component(kind, id);
    g.nodes.push(n);
    g.edges.push(wire(from, id, port));
    return n;
  }
  switch (index) {
    case 0:
      put("api", "app", "web");
      break;
    case 1:
    case 12:
      put("router", "balance", "web");
      for (const id of ["east", "west"]) put(id, "app", "router", "backend");
      if (index === 12) {
        g.workload.writes = 0.2;
        put("orders", "fan", "east");
        g.edges.push(wire("west", "orders"));
        put("items", "cache", "orders", "branch");
        put("store", "sql", "items", "origin");
        put("mail", "queue", "orders", "branch");
        put("send", "worker", "mail", "job");
      }
      break;
    case 2:
      put("store", "sql", "web");
      break;
    case 3:
    case 4:
    case 5:
      Object.assign(put("items", "cache", "web"), { coalesce: index !== 4 });
      Object.assign(put("store", "sql", "items", "origin"), { waiting: 200 });
      if (index !== 3) {
        g.workload.keys = 1;
        g.workload.segments[0]!.kind = "burst";
      }
      break;
    case 6:
      put("mail", "queue", "web");
      put("send", "worker", "mail", "job");
      break;
    case 7:
    case 8:
      Object.assign(put("partner", "external", "web"), {
        failure: 0,
        service: fixed(20),
        waiting: 100,
      });
      Object.assign(g.retry, {
        timeout: 30,
        retries: index === 7 ? 0 : 2,
        jitter: 0.5,
      });
      break;
    case 9:
      g.workload.segments[0]!.kind = "burst";
      put("gate", "bucket", "web");
      put("api", "app", "gate");
      break;
    case 10:
      put("guard", "breaker", "web");
      Object.assign(put("partner", "external", "guard"), { failure: 1 });
      break;
    case 11:
      put("fork", "fan", "web");
      put("left", "app", "fork", "branch");
      Object.assign(put("right", "app", "fork", "branch"), {
        service: fixed(14),
      });
      break;
    case 13:
      g.workload.writes = 0.3;
      put("route", "replicas", "web");
      put("primary", "sql", "route", "write");
      for (const id of ["one", "two"]) put(id, "sql", "route", "read");
      break;
    default:
      throw Error("Unknown scenario");
  }
  return g;
}
