import { useState } from "react";
import {
  edgeId,
  parseChaos,
  type Graph,
  type Chaos,
  type Fault,
} from "@archflow/contracts";
import type { Trial } from "./model";
import { f } from "./Views";
export const basic = (g: Graph): Chaos => ({
  version: 1,
  health: null,
  scale: null,
  faults: [],
  recovery: {
    bin: Math.max(1, Math.ceil(g.workload.duration / 20)),
    sustain: 2,
    success: 0.9,
    throughput: 1,
  },
});
const kinds = (kind: string): Fault["kind"][] =>
  kind === "link"
    ? ["disconnect", "delay", "loss"]
    : kind === "cache"
      ? ["outage", "flush"]
      : kind === "external"
        ? ["outage", "slow", "capacity", "errors"]
        : ["outage", "slow", "capacity"];
function field(label: string, n: number, set: (n: number) => void) {
  return (
    <label key={label}>
      {label}
      <input
        aria-label={label}
        type="number"
        step="any"
        value={n}
        onChange={(e) => set(Number(e.target.value))}
      />
    </label>
  );
}
export function Designer({
  g,
  p,
  change,
}: {
  g: Graph;
  p: Chaos | undefined;
  change: (plan: Chaos | undefined) => void;
}) {
  const nodes = g.nodes.filter((n) => "slots" in n || n.kind === "cache");
  const targets = [
    ...nodes.map((n) => ({ id: n.id, kind: n.kind })),
    ...g.edges
      .filter((e) => e.port !== "job")
      .map((e) => ({ id: edgeId(e), kind: "link" })),
  ];
  const pools = nodes.filter((n) => n.kind === "app" || n.kind === "worker");
  const type = (id: string) =>
    targets.find((n) => n.id === id)?.kind ?? "unknown";
  const defaults = (
    target: string,
    kind: Fault["kind"],
  ): Pick<Fault, "kind" | "target" | "value" | "work" | "restart"> => ({
    target,
    kind,
    value:
      kind === "slow" ? 4 : kind === "delay" ? 50 : kind === "loss" ? 0.5 : 1,
    work:
      type(target) === "link"
        ? "dispatch"
        : type(target) === "cache"
          ? "cold"
          : type(target) === "worker" && kind === "outage"
            ? "interrupt"
            : "finish",
    restart: 0,
  });
  let error = "";
  if (p)
    try {
      parseChaos(g, p);
    } catch (e) {
      error = String(e);
    }
  const h = p?.health,
    s = p?.scale;
  return (
    <div className="chaos">
      <label>
        <input
          type="checkbox"
          checked={!!p}
          onChange={(e) => change(e.target.checked ? basic(g) : undefined)}
        />{" "}
        Fault injection · virtual time
      </label>
      {p && (
        <>
          <div className="line">
            <h3>Disruption schedule</h3>
            <button
              disabled={p.faults.length >= 24}
              onClick={() => {
                let i = 1;
                while (p.faults.some((x) => x.id === "fault" + i)) i++;
                const id = targets[0]!.id;
                change({
                  ...p,
                  faults: [
                    ...p.faults,
                    {
                      id: "fault" + i,
                      start: Math.floor(g.workload.duration / 4),
                      duration: Math.max(
                        1,
                        Math.floor(g.workload.duration / 4),
                      ),
                      ...defaults(id, kinds(type(id))[0]!),
                    },
                  ],
                });
              }}
            >
              Add fault
            </button>
          </div>
          {p.faults.map((x, i) => {
            const edit = (v: Partial<Fault>) =>
              change({
                ...p,
                faults: p.faults.map((item, j) =>
                  i === j ? { ...item, ...v } : item,
                ),
              });
            const options =
              type(x.target) === "worker" && x.kind === "outage"
                ? ["finish", "interrupt"]
                : type(x.target) === "cache" && x.kind === "outage"
                  ? ["cold", "fallback"]
                  : [x.work];
            return (
              <div className="finding" key={i}>
                <div className="fields">
                  <label>
                    Fault ID
                    <input
                      value={x.id}
                      onChange={(e) => edit({ id: e.target.value })}
                    />
                  </label>
                  <label>
                    Target
                    <select
                      aria-label="Fault target"
                      value={x.target}
                      onChange={(e) =>
                        edit(
                          defaults(
                            e.target.value,
                            kinds(type(e.target.value))[0]!,
                          ),
                        )
                      }
                    >
                      {targets.map((n) => (
                        <option value={n.id} key={n.id}>
                          {n.id} · {n.kind}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Disruption
                    <select
                      aria-label="Fault type"
                      value={x.kind}
                      onChange={(e) =>
                        edit(
                          defaults(x.target, e.target.value as Fault["kind"]),
                        )
                      }
                    >
                      {kinds(type(x.target)).map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Existing work
                    <select
                      aria-label="Work policy"
                      value={x.work}
                      onChange={(e) =>
                        edit({ work: e.target.value as Fault["work"] })
                      }
                    >
                      {options.map((w) => (
                        <option key={w}>{w}</option>
                      ))}
                    </select>
                  </label>
                  {field("Start ms", x.start, (start) => edit({ start }))}
                  {field("Duration ms", x.duration, (duration) =>
                    edit({ duration }),
                  )}
                  {x.kind === "outage" &&
                    field("Restart ms", x.restart, (restart) =>
                      edit({ restart }),
                    )}
                  {!["outage", "flush", "disconnect"].includes(x.kind) &&
                    field(
                      x.kind === "slow"
                        ? "Time multiplier"
                        : x.kind === "capacity"
                          ? "Remaining slots"
                          : x.kind === "delay"
                            ? "Added delay ms"
                            : "Failure probability",
                      x.value,
                      (value) => edit({ value }),
                    )}
                </div>
                <div className="line">
                  <span>
                    Scheduled restoration · {x.start + x.duration + x.restart}{" "}
                    ms{" "}
                    {x.start + x.duration + x.restart >= g.workload.duration
                      ? "(outside run)"
                      : ""}
                  </span>
                  <button
                    onClick={() =>
                      change({
                        ...p,
                        faults: p.faults.filter((_, j) => i !== j),
                      })
                    }
                  >
                    Remove fault
                  </button>
                </div>
              </div>
            );
          })}
          {g.nodes.some((n) => n.kind === "balance") && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={!!h}
                  onChange={(e) =>
                    change({
                      ...p,
                      health: e.target.checked
                        ? { interval: 100, failures: 2, passes: 2 }
                        : null,
                    })
                  }
                />{" "}
                Health checks
              </label>
              {h && (
                <div className="fields">
                  {(["interval", "failures", "passes"] as const).map((k) =>
                    field(
                      "Probe " + k + (k === "interval" ? " ms" : ""),
                      h[k],
                      (v) => change({ ...p, health: { ...h, [k]: v } }),
                    ),
                  )}
                </div>
              )}
            </>
          )}
          {pools.length > 0 && (
            <label>
              <input
                type="checkbox"
                checked={!!s}
                onChange={(e) =>
                  change({
                    ...p,
                    scale: e.target.checked
                      ? {
                          target: pools[0]!.id,
                          min: 1,
                          max: 4,
                          step: 1,
                          interval: 100,
                          up: 4,
                          down: 0,
                          cooldown: 500,
                          startup: 250,
                          drain: 150,
                          unitCost: 0,
                        }
                      : null,
                  })
                }
              />{" "}
              Autoscaling · pooled instances
            </label>
          )}
          {s && (
            <div className="fields">
              <label>
                Pool
                <select
                  aria-label="Scale pool"
                  value={s.target}
                  onChange={(e) =>
                    change({ ...p, scale: { ...s, target: e.target.value } })
                  }
                >
                  {pools.map((n) => (
                    <option key={n.id}>{n.id}</option>
                  ))}
                </select>
              </label>
              {(
                [
                  "min",
                  "max",
                  "step",
                  "interval",
                  "up",
                  "down",
                  "cooldown",
                  "startup",
                  "drain",
                  "unitCost",
                ] as const
              ).map((k, i) =>
                field(
                  [
                    "Minimum instances",
                    "Maximum instances",
                    "Step",
                    "Evaluate ms",
                    "Queue up ≥",
                    "Queue down ≤",
                    "Cooldown ms",
                    "Startup ms",
                    "Drain ms",
                    "Cost / instance-s",
                  ][i]!,
                  s[k],
                  (v) => change({ ...p, scale: { ...s, [k]: v } }),
                ),
              )}
            </div>
          )}
          <h3>Sustained service criteria</h3>
          <p>
            Separate from whole-run objectives. Recovery requires consecutive
            full bins after the last restoration.
          </p>
          <div className="fields">
            {(["bin", "sustain", "success", "throughput"] as const).map(
              (k, i) =>
                field(
                  [
                    "Bin ms",
                    "Consecutive bins",
                    "Minimum exit success",
                    "Minimum successful /s",
                  ][i]!,
                  p.recovery[k],
                  (v) => change({ ...p, recovery: { ...p.recovery, [k]: v } }),
                ),
            )}
          </div>
          {error && <p className="warn">Invalid schedule · {error}</p>}
        </>
      )}
    </div>
  );
}
export function Timeline({ t }: { t: Trial }) {
  const z = t.reps[0]?.resilience,
    [index, I] = useState(0);
  if (!z)
    return (
      <p>
        Enable Fault injection under Experiments or run a resilience suite.
        Select a run with a recorded seed.
      </p>
    );
  const b = z.bins[index];
  return (
    <>
      <h2>Resilience timeline · {t.spec.name}</h2>
      <p>
        {t.status} · first seed {t.reps[0]?.seed} · {z.plan.recovery.sustain}{" "}
        consecutive {z.plan.recovery.bin} ms bins with success ≥{" "}
        {z.plan.recovery.success} and ≥ {z.plan.recovery.throughput}/s. Missing
        times are unobserved.
      </p>
      <div className="numbers">
        {[
          ["Onset ms", z.onset],
          ["Restored ms", z.restoration],
          ["Recovery confirmed ms", z.recovered],
          ["Violation ms", z.violationMs],
          ["Degraded ms", z.degradedMs],
          ["Time meeting criteria", z.availability],
          ["Later losses of stability", z.relapses],
        ].map(([k, v]) => (
          <div key={k}>
            {k}
            <strong>{f(v as number | null)}</strong>
          </div>
        ))}
      </div>
      <div className="line">
        <h3>Infrastructure transitions</h3>
        <span>
          {z.exposed} exposed routes · {z.diverted} diverted · {z.decisions}{" "}
          scaling decisions · {z.omitted} omitted markers
        </span>
      </div>
      <div className="markers">
        {z.transitions.map((a, i) => (
          <button
            key={i}
            onClick={() => {
              const j = z.bins.findIndex((b) => b.from <= a.at && a.at < b.to);
              if (j >= 0) I(j);
            }}
          >
            {a.at} ms · {a.target} · {a.event}{" "}
            {a.detail != null
              ? a.detail +
                (["eligible", "excluded"].includes(a.event) ? " ms" : " units")
              : ""}
          </button>
        ))}
      </div>
      {b && (
        <>
          <h3>Successful exits per second · select a measured interval</h3>
          <div className="bars">
            {z.bins.map((v, i) => (
              <button
                key={i}
                aria-label={"Inspect " + v.from + " ms"}
                title={v.from + "–" + v.to + " ms · " + f(v.throughput) + "/s"}
                aria-pressed={index === i}
                onClick={() => I(i)}
                style={{ flex: v.to - v.from }}
              >
                <i
                  style={{
                    height:
                      (100 * v.throughput) /
                        Math.max(1, ...z.bins.map((q) => q.throughput)) +
                      "%",
                    background:
                      v.pass == null
                        ? "var(--dim)"
                        : v.pass
                          ? "var(--teal)"
                          : "var(--amber)",
                  }}
                />
              </button>
            ))}
          </div>
          <p>
            Mint passes · amber breaches · gray undefined. Zero height means
            zero throughput. State readings precede events at the right
            endpoint.
          </p>
          <div className="line">
            <button disabled={!index} onClick={() => I(index - 1)}>
              Previous
            </button>
            <b>
              {b.from}–{b.to} ms ·{" "}
              {b.pass == null ? "unknown" : b.pass ? "pass" : "breach"}
            </b>
            <button
              disabled={index === z.bins.length - 1}
              onClick={() => I(index + 1)}
            >
              Next
            </button>
          </div>
          <p>
            {f(b.throughput)} successful/s · {b.offered} offered · {b.failed}{" "}
            failed · {b.rejected} rejected (
            {f((b.rejected * 1000) / (b.to - b.from))}/s) · {b.timeouts}{" "}
            timeouts ({f((b.timeouts * 1000) / (b.to - b.from))}/s) ·{" "}
            {b.retries} retries · {b.backlog} waiting · {b.jobs} outstanding
            jobs
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Resource",
                    "State",
                    "Slots busy / target",
                    "Waiting",
                    "Instances",
                    "Starting",
                    "Draining",
                    "Breaker",
                    "Routes since warm-up",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.states.map((c) => (
                  <tr key={c.id}>
                    <td>{c.id}</td>
                    <td className={c.state !== "healthy" ? "warn" : ""}>
                      {c.state}
                      {!c.eligible ? " · excluded" : ""}
                    </td>
                    <td>
                      {c.busy} / {c.slots}
                    </td>
                    <td>{c.queue}</td>
                    <td>{c.instances ?? "—"}</td>
                    <td>{c.pending}</td>
                    <td>{c.draining}</td>
                    <td>{c.breaker}</td>
                    <td>
                      {Object.entries(c.routes)
                        .map(([id, n]) => id + " " + n)
                        .join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
