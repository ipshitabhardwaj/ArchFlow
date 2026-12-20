import { scenario, type Fault, type Chaos } from "@archflow/contracts";
import { snapshot, defaults } from "./model";
export const suites = [
  "App failover",
  "SQL slowdown",
  "Cold cache",
  "Retry storm",
  "Breaker protection",
  "Worker stoppage",
  "Flash scaling",
  "Compound faults",
  "Commerce resilience",
  "Admission control",
];
export function resilienceSuite(i: number, project = "Resilience") {
  const output = [];
  for (let option = 0; option < (i === 0 || i === 2 ? 3 : 2); option++) {
    const g = scenario([1, 2, 3, 8, 10, 6, 0, 12, 12, 9][i]!);
    const w = g.workload,
      segment = w.segments[0]!;
    w.duration = 8000;
    w.warmup = 500;
    segment.kind = "poisson";
    segment.rate = [160, 120, 350, 70, 110, 50, 140, 160, 160, 160][i]!;
    const edit = (id: string, v: object) =>
      Object.assign(g.nodes.find((n) => n.id === id)!, v);
    const p: Chaos = {
      version: 1,
      faults: [],
      health: null,
      scale: null,
      recovery: {
        bin: 250,
        sustain: 3,
        success: 0.9,
        throughput: segment.rate * 0.5,
      },
    };
    const fault = (
      target: string,
      kind: Fault["kind"] = "outage",
      value = 1,
      work: Fault["work"] = "finish",
      start = 2000,
      duration = 2000,
      restart = 0,
    ) =>
      p.faults.push({
        id: "f" + p.faults.length,
        target,
        kind,
        value,
        work,
        start,
        duration,
        restart,
      });
    const autoscale = (target: string) => {
      p.scale = {
        target,
        min: 1,
        max: 5,
        step: 1,
        interval: 100,
        cooldown: 500,
        startup: 300,
        drain: 200,
        up: 3,
        down: 0,
        unitCost: 1,
      };
    };
    let label = "";
    switch (i) {
      case 0:
        label = ["single", "two slow probes", "two fast probes"][option]!;
        if (!option) {
          g.nodes = g.nodes.filter((n) => n.id !== "west");
          g.edges = g.edges.filter((e) => e.to !== "west");
        }
        p.health = {
          interval: option === 2 ? 25 : 250,
          failures: 2,
          passes: 2,
        };
        fault("east", "outage", 1, "finish", 2000, 2000, 250);
        break;
      case 1:
        label = option ? "four connections" : "two connections";
        edit("store", { slots: option ? 4 : 2, waiting: 120 });
        g.retry.timeout = 100;
        fault("store", "slow", 5);
        break;
      case 2:
        label = ["fail closed", "fallback", "fallback and share"][option]!;
        w.keys = 5;
        edit("items", { coalesce: option === 2, ttl: 5000 });
        fault(
          "items",
          "outage",
          1,
          option ? "fallback" : "cold",
          2000,
          1800,
          200,
        );
        break;
      case 3:
        label = option ? "three retries" : "no retries";
        g.retry.retries = option ? 3 : 0;
        g.retry.timeout = 80;
        fault("partner", "slow", 8);
        break;
      case 4:
        label = option ? "breaker" : "direct";
        edit("partner", { failure: 0 });
        if (!option) {
          g.nodes = g.nodes.filter((n) => n.id !== "guard");
          g.edges = [{ ...g.edges[0]!, to: "partner" }];
        }
        fault("partner", "errors", 1);
        break;
      case 5:
        label = option ? "four consumers" : "two consumers";
        edit("send", { slots: option ? 4 : 2, failure: 0 });
        edit("mail", { capacity: 150 });
        fault("send", "outage", 1, "interrupt");
        break;
      case 6:
        label = option ? "elastic" : "fixed";
        w.segments.push(
          { ...segment, at: 2000, rate: 800 },
          { ...segment, at: 5000 },
        );
        if (option) autoscale("api");
        break;
      case 7:
      case 8:
        label = option ? "redundant + scaled" : "static";
        p.health = { interval: 100, failures: 2, passes: 2 };
        edit("send", { slots: 5, failure: 0.05 });
        if (option) {
          autoscale("send");
          edit("store", { slots: 6 });
          edit("mail", { capacity: 200 });
        }
        fault("east");
        fault("store", "capacity", 1, "finish", 2000, 1600);
        fault("items", "outage", 1, "fallback", 2300, 1000);
        fault("orders:branch:items", "loss", 0.15, "dispatch", 2800, 1500);
        if (i === 8) {
          fault("send", "outage", 1, "interrupt", 3200, 1200, 300);
          fault("web:next:router", "delay", 30, "dispatch", 2300, 2500);
          g.retry.timeout = 120;
          g.retry.retries = 1;
        }
        break;
      case 9:
        label = option ? "gate 100/s" : "gate 10000/s";
        edit("gate", { refill: option ? 100 : 10000 });
        fault("api", "slow", 3);
        break;
      default:
        throw Error("Unknown suite");
    }
    output.push(
      snapshot(g, {
        ...defaults,
        project,
        name: suites[i] + " · " + label,
        chaos: p,
        slo: { success: 0.95, p95: 150, timeouts: 0.05 },
      }),
    );
  }
  return output;
}
