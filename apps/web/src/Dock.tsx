import {
  EmptyState,
  LatencyBars,
  Outcomes,
  Panelhead,
  Provenance,
  Strip,
  UtilBars,
} from "./observe";
import { useState } from "react";
import {
  Activity,
  ChartNoAxesCombined,
  ScrollText,
  Route,
  Terminal,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  TriangleAlert,
  CheckCircle2,
} from "lucide-react";
import { Workload } from "./Inspector";
import { Btn, Pick } from "./ui";
import { fmt, type Document } from "./editor";
import { filterTraces, saturation, percent, status } from "./metrics";
import type { RunData, Sample } from "./protocol";
export const tabs = [
  "Workload",
  "Overview",
  "Components",
  "Traces",
  "Events",
  "Diagnostics",
] as const;
export type Tab = (typeof tabs)[number];
const symbols = [
  SlidersHorizontal,
  Activity,
  ChartNoAxesCombined,
  Route,
  ScrollText,
  Terminal,
];
const seconds = (ms: number) => fmt(ms / 1000, 3) + " s";
function Chart({ points, warm }: { points: Sample[]; warm: number }) {
  const last = points.at(-1);
  if (!last || points.length < 2)
    return <p>Waiting for two measured samples.</p>;
  const x = (t: number) => 46 + (310 * t) / (last.ms || 1);
  return (
    <div className="chart">
      <b>Cumulative requests</b>
      <small>
        Generated · <em>Completed</em> · <span className="red">Dropped</span>
      </small>
      <svg
        viewBox="0 0 390 100"
        role="img"
        aria-label="Cumulative requests over virtual time"
      >
        {[10, 44, 78].map((y) => (
          <path
            key={y}
            d={"M46 " + y + "H356"}
            style={{ stroke: "var(--line)" }}
          />
        ))}
        <text x="0" y="14">
          {fmt(last.generated)}
        </text>
        <text x="30" y="79">
          0
        </text>
        <text x="46" y="96">
          0 s
        </text>
        <text textAnchor="end" x="358" y="96">
          {seconds(last.ms)}
        </text>
        {warm <= last.ms && warm > 0 && (
          <>
            <path
              d={"M" + x(warm) + " 8v70"}
              strokeDasharray="4 4"
              style={{ stroke: "var(--muted)" }}
            />
            <text x={x(warm) > 280 ? x(warm) - 64 : x(warm) + 4} y="20">
              Warm-up
            </text>
          </>
        )}
        {(["generated", "completed", "dropped"] as const).map((k, i) => (
          <polyline
            key={k}
            fill="none"
            style={{ stroke: ["var(--info)", "var(--ok)", "var(--bad)"][i] }}
            strokeWidth="2"
            strokeDasharray={i === 1 ? "5 3" : undefined}
            points={points
              .map(
                (p) =>
                  x(p.ms) + "," + (78 - (68 * p[k]) / (last.generated || 1)),
              )
              .join(" ")}
          />
        ))}
      </svg>
    </div>
  );
}
function Explorer({
  run,
  focus,
}: {
  run: RunData;
  focus: (id: string) => void;
}) {
  const [query, q] = useState(""),
    [outcome, o] = useState(""),
    [id, pick] = useState(0);
  const rows = filterTraces(run.traces, query, outcome);
  const t = rows.find((t) => t.id === id) ?? rows[0];
  return (
    <div className="explorer">
      <div>
        <div className="row">
          <input
            type="search"
            aria-label="Request ID"
            value={query}
            placeholder="Request ID"
            onChange={(e) => q(e.target.value)}
          />
          <Pick
            title="Trace outcome"
            value={outcome}
            choices={[
              ["", "All outcomes"],
              ["completed", "Completed"],
              ["dropped", "Dropped"],
              ["inFlight", "In flight"],
            ]}
            onChange={o}
          />
        </div>
        <p>
          First {run.limit} arrivals from {fmt(run.offset)} ms · targeted sample
        </p>
        {rows.map((r) => (
          <button
            key={r.id}
            aria-pressed={t?.id === r.id}
            onClick={() => pick(r.id)}
          >
            #{r.id}
            <span>{r.outcome}</span>
            <code>
              {r.latencyMs === null ? "Open" : fmt(r.latencyMs) + " ms"}
            </code>
          </button>
        ))}
      </div>
      {t ? (
        <div>
          <b>
            Request #{t.id} · {t.outcome} · arrived {fmt(t.arrivalMs, 5)} ms ·{" "}
            {t.latencyMs === null
              ? "unfinished"
              : fmt(t.latencyMs, 4) + " ms total"}
          </b>
          {t.intervals.map((a, i) => {
            const end = run.packet!.info.nowMs;
            const scale = 100 / ((t.latencyMs ?? end - t.arrivalMs) || 1);
            return (
              <button
                key={i}
                className={"segment " + a.kind}
                onClick={() => focus(a.nodeId)}
              >
                <span title={a.nodeId}>
                  {a.nodeId} · {a.kind}
                </span>
                <i>
                  <u
                    style={{
                      left: (a.startMs - t.arrivalMs) * scale + "%",
                      width:
                        Math.max(0.25, ((a.endMs ?? end) - a.startMs) * scale) +
                        "%",
                    }}
                  />
                </i>
                <code>
                  {fmt(a.startMs, 3)} →{" "}
                  {a.endMs === null ? "open" : fmt(a.endMs, 3)} ms
                </code>
              </button>
            );
          })}
        </div>
      ) : (
        <p>
          No matching retained requests. Pause or finish to retrieve traces.
          Sampling can miss drops.
        </p>
      )}
    </div>
  );
}
export function Dock({
  doc,
  change,
  tab,
  show,
  run,
  focus,
  height,
  resize,
  locked,
  stale,
}: {
  doc: Document;
  change: (fn: (d: Document) => void) => void;
  tab: Tab;
  show: (t: Tab) => void;
  run: RunData;
  focus: (id: string) => void;
  height: number;
  resize: (n: number) => void;
  locked: boolean;
  stale: boolean;
}) {
  const r = run.result,
    w = r?.observation,
    p = run.packet,
    i = p?.info,
    g = i?.global,
    lat = w?.latency;
  const duration =
    run.manifest?.workload.durationMs ?? doc.model.workload.durationMs;
  const hot = r ? saturation(r) : [];
  const name = (id: string) => (run.names?.[id] ?? id) + " · " + id;
  const open = height > 0;
  return (
    <section className="dock">
      <nav className="row">
        <div className="row tablist">
          {tabs.map((t, j) => {
            const Icon = symbols[j]!;
            return (
              <button
                key={t}
                aria-label={t}
                aria-pressed={tab === t && open}
                onClick={() => show(t)}
              >
                <Icon />
                {t}
                {t === "Traces" && !!run.traces.length && (
                  <small>{run.traces.length}</small>
                )}
              </button>
            );
          })}
        </div>
        <div className="row push">
          <code>
            {seconds(i?.nowMs ?? 0)} / {seconds(duration)} virtual
          </code>
          <progress
            aria-label="Simulation progress"
            max={duration}
            value={i?.nowMs ?? 0}
          />
          <Btn
            tip={open ? "Collapse panel" : "Expand panel"}
            onClick={() => resize(open ? 0 : 245)}
          >
            {open ? <ChevronDown /> : <ChevronUp />}
          </Btn>
        </div>
      </nav>
      {open && (
        <div className="panel">
          {tab === "Workload" ? (
            <fieldset disabled={locked}>
              <div className="row split">
                <b>Workload configuration</b>
                <button className="link" onClick={() => focus("")}>
                  Runtime limits & tracing <SlidersHorizontal />
                </button>
              </div>
              <Workload doc={doc} change={change} compact />
              <p>
                Duration includes warm-up. Latency counts successful exits
                during measurement. Unfinished requests remain in flight.
              </p>
            </fieldset>
          ) : !i ? (
            <EmptyState
              icon={<Activity />}
              title={run.error ? "The run stopped" : "No measurements yet"}
            >
              {run.error ??
                "Run or step through a simulation to inspect measured data."}
            </EmptyState>
          ) : tab === "Overview" ? (
            <>
              <Strip
                items={[
                  { k: "Throughput", v: fmt(w?.throughput), unit: "req/s" },
                  { k: "Offered", v: fmt(w?.offeredPerSecond), unit: "req/s" },
                  { k: "P95 latency", v: fmt(lat?.p95Ms), unit: "ms" },
                  {
                    k: "Drop rate",
                    v: percent(w?.dropRate),
                    ...(w?.dropRate ? { tone: "bad" as const } : {}),
                  },
                  { k: "In flight", v: fmt(g?.inFlight) },
                  { k: "Generated", v: fmt(g?.generated) },
                  { k: "In transit", v: fmt(i.transit) },
                ]}
              />
              <Provenance
                parts={[
                  r && w?.elapsedMs
                    ? "Rates and latency: " +
                      fmt(w.elapsedMs) +
                      " ms observation window after warm-up"
                    : "Counts cover the full run so far; rates and exact percentiles arrive on pause or finish",
                  "virtual time " +
                    seconds(i.nowMs) +
                    " of " +
                    seconds(duration),
                  run.manifest?.semantics,
                ]}
              />
              <div className="obs-grid">
                <div>
                  <Panelhead
                    title="Cumulative requests"
                    note="full run, per sample"
                  />
                  <Chart
                    points={run.samples}
                    warm={run.manifest!.workload.warmupMs}
                  />
                </div>
                <div>
                  <Panelhead
                    title="Success latency"
                    note="observation window"
                  />
                  {lat ? (
                    <LatencyBars
                      rows={[
                        { k: "mean", v: lat.meanMs },
                        { k: "P50", v: lat.p50Ms },
                        { k: "P95", v: lat.p95Ms },
                        { k: "P99", v: lat.p99Ms },
                        { k: "max", v: lat.maxMs },
                      ]}
                    />
                  ) : (
                    <small>Available after pause or finish.</small>
                  )}
                </div>
                <div>
                  <Panelhead title="Request outcomes" note="full run" />
                  <Outcomes
                    total={g?.generated ?? 0}
                    parts={[
                      { k: "completed", v: g?.completed ?? 0, tone: "ok" },
                      { k: "dropped", v: g?.dropped ?? 0, tone: "bad" },
                      { k: "failed", v: g?.failed ?? 0, tone: "warn" },
                      { k: "in flight", v: g?.inFlight ?? 0, tone: "info" },
                    ]}
                  />
                </div>
                {r && (
                  <div>
                    <Panelhead
                      title="Utilization"
                      note="time-weighted · dashed line = 90 %"
                    />
                    <UtilBars
                      focus={focus}
                      rows={r.components.map((c) => ({
                        id: c.id,
                        label: run.names?.[c.id] ?? c.id,
                        value: c.utilization,
                        note: c.id,
                      }))}
                    />
                  </div>
                )}
              </div>
              {r && w && lat ? (
                <>
                  <div className="evidence">
                    {!w.elapsedMs ? (
                      <span>Waiting for the observation window.</span>
                    ) : hot.length ? (
                      hot.map((c) => (
                        <button
                          className="amber"
                          key={c.id}
                          onClick={() => focus(c.id)}
                        >
                          <TriangleAlert />
                          {name(c.id)} · {percent(c.utilization)} utilization ·{" "}
                          {fmt(c.meanDepth)} mean queue · {fmt(c.rejections)}{" "}
                          rejected during measurement
                        </button>
                      ))
                    ) : (
                      <span>
                        <CheckCircle2 /> No saturation signal in the available
                        measurements.
                      </span>
                    )}
                  </div>
                  <p>
                    Success latency (ms) · mean {fmt(lat.meanMs)} · P50{" "}
                    {fmt(lat.p50Ms)} · P95 {fmt(lat.p95Ms)} · P99{" "}
                    {fmt(lat.p99Ms)} · max {fmt(lat.maxMs)} &nbsp; | &nbsp;
                    Error rate {percent(w.errorRate)} · rates and latency
                    exclude warm-up exits · counts cover the full run.
                  </p>
                </>
              ) : (
                <p>
                  Full-run counts · rates and exact percentiles update on pause
                  or finish.
                </p>
              )}
            </>
          ) : tab === "Components" ? (
            <>
              {r && (
                <div className="obs-grid">
                  <div>
                    <Panelhead
                      title="Mean queue depth"
                      note="observation window · requests"
                    />
                    <LatencyBars
                      unit=""
                      rows={r.components.map((c) => ({
                        k: run.names?.[c.id] ?? c.id,
                        v: c.meanDepth,
                      }))}
                    />
                  </div>
                  <div>
                    <Panelhead title="Mean wait" note="observation window" />
                    <LatencyBars
                      rows={r.components.map((c) => ({
                        k: run.names?.[c.id] ?? c.id,
                        v: c.meanWaitMs,
                      }))}
                    />
                  </div>
                </div>
              )}
              <table>
                <thead>
                  <tr>
                    {[
                      "Station",
                      "Busy slots",
                      "Queue now",
                      "Utilization",
                      "Mean depth",
                      "Wait ms",
                      "Service ms",
                      "Admitted",
                      "Rejected",
                      "P(wait)",
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {p!.gauges.map((v) => {
                    const c = r?.components.find((c) => c.id === v.id);
                    return (
                      <tr key={v.id}>
                        <td>
                          <button className="link" onClick={() => focus(v.id)}>
                            {name(v.id)}
                          </button>
                        </td>
                        <td>
                          {v.active}/{v.capacity}
                        </td>
                        <td>{v.depth}</td>
                        <td>{percent(c?.utilization)}</td>
                        <td>{fmt(c?.meanDepth)}</td>
                        <td>{fmt(c?.meanWaitMs)}</td>
                        <td>{fmt(c?.meanServiceMs)}</td>
                        <td>{fmt(c?.admissions)}</td>
                        <td>{fmt(v.rejections)}</td>
                        <td>{percent(c?.probabilityWait)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p>
                Slots and queue are instantaneous. Other columns use the
                observed window. P(wait) counts queued admissions. Utilization
                is time-weighted.
              </p>
            </>
          ) : tab === "Traces" ? (
            <Explorer run={run} focus={focus} />
          ) : tab === "Events" ? (
            <>
              <p>
                Last 240 retained observations, newest first. Fast mode samples
                the last pop of each 512-event batch. Times are virtual.
              </p>
              {[...run.events].reverse().map((e, j) => (
                <button
                  className="event"
                  key={j}
                  onClick={() => focus(e.nodeId)}
                >
                  <code>{fmt(e.atMs, 5)} ms</code>
                  <span>#{e.requestId}</span>
                  <b>{e.kind}</b>
                  {name(e.nodeId)}{" "}
                  {"waitMs" in e
                    ? " · " + fmt(e.waitMs) + " ms waiting"
                    : "to" in e
                      ? " → " + e.to
                      : "depth" in e
                        ? " · depth " + e.depth
                        : ""}
                </button>
              ))}
            </>
          ) : (
            <>
              <b>
                {status(run.phase)} · {i.reason ?? "in progress"}{" "}
                {stale ? "· earlier snapshot" : ""}
              </b>
              <p>{i.error}</p>
              <p>
                {fmt(i.processed)} events processed · {fmt(i.pending)} pending ·
                peak {fmt(i.peakPending)} · {fmt(i.nowMs)} ms virtual ·{" "}
                {fmt(run.wall)} ms wall including pauses · {fmt(p?.cpu)} ms
                batch processing
              </p>
              <p>
                Seed {run.manifest?.seed} · warm-up{" "}
                {fmt(run.manifest?.workload.warmupMs)} ms · observation{" "}
                {fmt(w?.elapsedMs)} ms · entering {fmt(w?.initialInFlight)} ·
                exiting stock {fmt(w?.finalInFlight)}
              </p>
              <p>
                Full run · generated {fmt(g?.generated)} = {fmt(g?.completed)}{" "}
                completed + {fmt(g?.failed)} failed + {fmt(g?.dropped)} dropped
                + {fmt(g?.cancelled)} cancelled + {fmt(g?.inFlight)} in flight
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
