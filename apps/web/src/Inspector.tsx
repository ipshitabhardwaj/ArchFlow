import {
  Copy,
  Trash2,
  Link2,
  SlidersHorizontal,
  ChevronRight,
  Settings2,
  Unplug,
} from "lucide-react";
import { Field, Pick, Tile, Btn } from "./ui";
import { roles, label, type Document } from "./editor";
type Editor = {
  doc: Document;
  change: (update: (d: Document) => void) => void;
};
export function Workload({
  doc,
  change,
  compact = false,
}: Editor & { compact?: boolean }) {
  const { workload: w, seed } = doc.model;
  return (
    <div className={compact ? "setup" : "stack"}>
      <label className="field">
        Arrival pattern
        <Pick
          title="Arrival pattern"
          value={w.arrivals}
          choices={[
            ["poisson", "Poisson"],
            ["constant", "Constant"],
          ]}
          onChange={(v) =>
            change((d) => {
              d.model.workload.arrivals =
                v === "constant" ? "constant" : "poisson";
            })
          }
        />
      </label>
      <Field
        title="Arrival rate"
        value={w.ratePerSecond}
        min={0.001}
        max={100000}
        unit="req/s"
        decimal
        onChange={(v) =>
          change((d) => {
            d.model.workload.ratePerSecond = +v;
          })
        }
      />
      <Field
        title="Duration"
        value={w.durationMs}
        min={1}
        max={86400000}
        unit="ms"
        onChange={(v) =>
          change((d) => {
            d.model.workload.durationMs = +v;
          })
        }
      />
      <Field
        title="Warm-up"
        value={w.warmupMs}
        max={86399999}
        unit="ms"
        onChange={(v) =>
          change((d) => {
            d.model.workload.warmupMs = +v;
          })
        }
      />
      <Field
        title="Random seed"
        value={seed}
        max={4294967295}
        onChange={(v) =>
          change((d) => {
            d.model.seed = +v;
          })
        }
      />
    </div>
  );
}
export function Inspector({
  doc,
  change,
  selection,
  del,
  duplicate,
  connect,
  select,
  locked,
}: Editor & {
  selection: string[];
  del: () => void;
  duplicate: () => void;
  connect: (from: string, to: string) => void;
  select: (ids: string[]) => void;
  locked: boolean;
}) {
  const { nodes, edges } = doc.model.architecture,
    id = selection[0],
    i = nodes.findIndex((n) => n.id === id),
    n = nodes[i];
  const j = edges.findIndex((e) => e.from + ">" + e.to === id),
    edge = edges[j];
  const output = edges.find((e) => e.from === id);
  const limits = doc.model.limits;
  const service = n && n.kind !== "client" ? n.service : null;
  return (
    <aside className="right">
      <div className="sectionHead row split">
        <h2>Inspector</h2>
        <Btn
          tip="Experiment settings"
          aria-pressed={!id}
          onClick={() => select([])}
        >
          <Settings2 />
        </Btn>
      </div>
      <fieldset key={id ?? "workload"} disabled={locked}>
        {selection.length > 1 ? (
          <>
            <h3>{selection.length} items selected</h3>
            <button onClick={del}>Delete selection</button>
          </>
        ) : n ? (
          <>
            <div className="row identity">
              <Tile kind={n.kind} />
              <div>
                <b>{roles[n.kind]}</b>
                <code>{id}</code>
              </div>
            </div>
            <div className="stack">
              <Field
                title="Component name"
                value={label(doc, n.id)}
                max={64}
                onChange={(v) =>
                  change((d) => {
                    d.layout.find((v) => v.id === id)!.name = v;
                  })
                }
              />
            </div>
            {n.kind === "client" ? (
              <>
                <h3>Workload</h3>
                <Workload doc={doc} change={change} />
              </>
            ) : (
              service && (
                <>
                  <h3>Capacity</h3>
                  <div className="stack">
                    <Field
                      title={
                        n.kind === "app"
                          ? "Worker concurrency"
                          : "Connection pool"
                      }
                      unit={n.kind === "app" ? "workers" : "slots"}
                      min={1}
                      max={4096}
                      value={n.kind === "app" ? n.workers : n.connections}
                      onChange={(v) =>
                        change((d) =>
                          Object.assign(
                            d.model.architecture.nodes[i]!,
                            n.kind === "app"
                              ? { workers: +v }
                              : { connections: +v },
                          ),
                        )
                      }
                    />
                    <Field
                      title="Queue capacity"
                      value={n.queueCapacity}
                      max={100000}
                      unit="requests"
                      onChange={(v) =>
                        change((d) =>
                          Object.assign(d.model.architecture.nodes[i]!, {
                            queueCapacity: +v,
                          }),
                        )
                      }
                    />
                    <p>
                      Waiting positions exclude active{" "}
                      {n.kind === "app" ? "workers" : "connections"}.
                    </p>
                  </div>
                  <h3>Service time</h3>
                  <div className="stack">
                    <label className="field">
                      Distribution
                      <Pick
                        title="Distribution"
                        value={service.kind}
                        choices={[
                          ["fixed", "Fixed"],
                          ["exponential", "Exponential"],
                        ]}
                        onChange={(v) =>
                          change((d) => {
                            const t =
                              service.kind === "fixed"
                                ? service.ms
                                : service.meanMs;
                            Object.assign(d.model.architecture.nodes[i]!, {
                              service:
                                v === "fixed"
                                  ? { kind: v, ms: t }
                                  : { kind: v, meanMs: t },
                            });
                          })
                        }
                      />
                    </label>
                    <Field
                      title={
                        service.kind === "fixed"
                          ? "Processing time"
                          : "Mean duration"
                      }
                      value={
                        service.kind === "fixed" ? service.ms : service.meanMs
                      }
                      decimal
                      min={0.001}
                      max={3600000}
                      unit="ms"
                      onChange={(v) =>
                        change((d) =>
                          Object.assign(d.model.architecture.nodes[i]!, {
                            service:
                              service.kind === "fixed"
                                ? { kind: "fixed", ms: +v }
                                : { kind: "exponential", meanMs: +v },
                          }),
                        )
                      }
                    />
                  </div>
                </>
              )
            )}
            <h3>Connection</h3>
            {output ? (
              <button
                className="connection"
                onClick={() => select([output.from + ">" + output.to])}
              >
                <Link2 />
                {label(doc, output.to)}
                <ChevronRight />
              </button>
            ) : (
              <Pick
                title="Connect to"
                value=""
                choices={[
                  ["", "Connect to…"],
                  ...nodes
                    .filter(
                      (t) =>
                        t.kind !== "client" &&
                        t.id !== id &&
                        !edges.some((e) => e.to === t.id),
                    )
                    .map(
                      (t) => [t.id, label(doc, t.id) + " · " + t.id] as const,
                    ),
                ]}
                onChange={(to) => {
                  if (to) connect(n.id, to);
                }}
              />
            )}
            <div className="actions row">
              {n.kind !== "client" && (
                <button onClick={duplicate}>
                  <Copy />
                  Duplicate
                </button>
              )}
            </div>
            <div className="danger">
              <Btn tip="Delete component" onClick={del}>
                <Trash2 />
                Delete
              </Btn>
            </div>
          </>
        ) : edge ? (
          <>
            <div className="row identity">
              <Link2 />
              Network connection
            </div>
            <p>
              From {label(doc, edge.from)} ({edge.from})
            </p>
            <p>
              To {label(doc, edge.to)} ({edge.to})
            </p>
            <Field
              title="Network delay"
              unit="ms"
              value={edge.delayMs}
              decimal
              max={3600000}
              onChange={(v) =>
                change((d) => {
                  d.model.architecture.edges[j]!.delayMs = +v;
                })
              }
            />
            <p>
              One-way transit adds to request latency without occupying a
              service slot.
            </p>
            <div className="danger">
              <button onClick={del}>
                <Unplug />
                Delete connection
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="identity row">
              <SlidersHorizontal />
              Experiment settings
            </div>
            <Workload doc={doc} change={change} />
            <h3>Trace sampling</h3>
            <div className="stack">
              <Field
                title="Trace limit"
                value={doc.traceLimit}
                max={256}
                onChange={(v) =>
                  change((d) => {
                    d.traceLimit = +v;
                  })
                }
              />
              <Pick
                title="Trace start"
                value={doc.traceStart}
                choices={[
                  ["measurement", "After warm-up"],
                  ["startup", "From startup"],
                ]}
                onChange={(v) =>
                  change((d) => {
                    d.traceStart = v === "startup" ? "startup" : "measurement";
                  })
                }
              />
              <p>
                Retains the first N arrivals from this point. This sample favors
                earlier requests.
              </p>
            </div>
            <h3>Runtime ceilings</h3>
            <div className="stack">
              {(
                [
                  ["maxEvents", "Processed events", 50000000],
                  ["maxInFlight", "In-flight requests", 100000],
                  ["maxPending", "Pending events", 100001],
                  ["maxSamples", "Latency samples", 1000000],
                ] as const
              ).map(([k, t, max]) => (
                <Field
                  key={k}
                  title={t}
                  min={1}
                  max={max}
                  value={limits[k] ?? max}
                  onChange={(v) =>
                    change((d) => {
                      d.model.limits[k] = +v;
                    })
                  }
                />
              ))}
            </div>
          </>
        )}
      </fieldset>
    </aside>
  );
}
