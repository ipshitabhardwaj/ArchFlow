import { useState, useRef, useEffect, useMemo, type ReactNode } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  Background,
  Controls,
  MiniMap,
  MarkerType,
  useReactFlow,
  useViewport,
  type NodeProps,
  type Node,
  applyNodeChanges,
} from "@xyflow/react";
import {
  Undo2,
  Redo2,
  Upload,
  Download,
  Play,
  Pause,
  StepForward,
  RotateCcw,
  Square,
  PanelLeft,
  PanelRight,
  ChevronDown,
  Map as MapIcon,
} from "lucide-react";
import { z } from "zod";
import {
  scenario,
  cases,
  parseGraph,
  component,
  distributedSchema,
  wire,
  type Graph,
  type GraphNode,
  type Link,
  MAX_BYTES,
} from "@archflow/contracts";
import type {
  Distributed,
  DistributedResult,
} from "@archflow/simulation-engine";
import type { Control } from "./distributed.worker";
import { Btn, Pick, Field } from "./ui";
import { Brand, NavTabs, ThemeButton } from "./shell";
import { Workspace } from "./workspace";
import {
  EmptyState,
  LatencyBars,
  Outcomes,
  Panelhead,
  Provenance,
  Strip,
  Timeline,
  UtilBars,
} from "./observe";
import { useColors } from "./theme";
import { CATEGORIES, Glyph, Meter, Pips, Split } from "./infra";
import type { CollabState, Peer } from "./collab/useCollab";
// Subpath import: placement has no Yjs dependency, so the local studio does not pull the collaboration runtime in.
import { placeNew } from "@archflow/collab/placement";
import { fmt } from "./editor";
import "./distributed.css";
// The Minimap and Arrange buttons float over the top of the canvas, so fitted nodes keep clear of them.
const FIT_PADDING = {
  top: "56px",
  right: "24px",
  bottom: "24px",
  left: "24px",
} as const;

const names = {
  source: "Traffic source",
  app: "Application pool",
  balance: "Load balancer",
  cache: "Cache",
  sql: "SQL pool",
  replicas: "Replica router",
  queue: "Job queue",
  worker: "Worker pool",
  external: "Dependency",
  bucket: "Rate limiter",
  breaker: "Circuit breaker",
  fan: "Fan out",
};
type Kind = keyof typeof names;
const docSchema = z.strictObject({
  editorVersion: z.literal(2),
  model: distributedSchema,
  layout: z
    .array(z.strictObject({ id: z.string(), x: z.number(), y: z.number() }))
    .max(64),
});
type Doc = z.infer<typeof docSchema>;
type Info = ReturnType<Distributed["inspect"]>;
const key = "archflow.graph.v2";
function layout(g: Graph): Doc {
  const levels = new Map<string, number>();
  for (let i = 0; i < g.nodes.length; i++)
    for (const e of g.edges)
      levels.set(
        e.to,
        Math.min(
          g.nodes.length,
          Math.max(levels.get(e.to) ?? 0, 1 + (levels.get(e.from) ?? 0)),
        ),
      );
  const at = (id: string) => levels.get(id) ?? 0;
  return {
    editorVersion: 2,
    model: g,
    layout: g.nodes.map((n) => {
      const row = g.nodes.filter((x) => at(x.id) === at(n.id));
      return {
        id: n.id,
        x: at(n.id) * 276,
        y: (row.indexOf(n) - (row.length - 1) / 2) * 204,
      };
    }),
  };
}
function read(text: string) {
  if (new TextEncoder().encode(text).length > MAX_BYTES)
    throw Error("File exceeds 256 KiB");
  const value: unknown = JSON.parse(text);
  if (typeof value === "object" && value && "editorVersion" in value) {
    const d = docSchema.parse(value);
    if (
      new Set(d.model.nodes.map((n) => n.id)).size !== d.model.nodes.length ||
      d.model.nodes.length !== d.layout.length ||
      d.model.nodes.some(
        (n) => d.layout.filter((p) => p.id === n.id).length !== 1,
      )
    )
      throw Error("Invalid project layout");
    return d;
  }
  return layout(parseGraph(value));
}
function init() {
  try {
    return {
      doc: read(localStorage.getItem(key) ?? JSON.stringify(scenario(1))),
      error: "",
    };
  } catch {
    return {
      doc: layout(scenario(1)),
      error: "Unable to restore graph. Export before closing.",
    };
  }
}
function save(name: string, obj: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(obj)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.download = name + ".json";
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function ports(kind: Kind): Link["port"][] {
  return kind === "replicas"
    ? ["read", "write"]
    : kind === "worker"
      ? []
      : [
          kind === "balance"
            ? "backend"
            : kind === "queue"
              ? "job"
              : kind === "cache"
                ? "origin"
                : kind === "fan"
                  ? "branch"
                  : "next",
        ];
}
type Block = Node<
  {
    n: GraphNode;
    m?: DistributedResult["components"][number] | undefined;
    peers?: Peer[];
  },
  "infra"
>;
function Infra({ data: { n, m, peers = [] } }: NodeProps<Block>) {
  const caption =
    "slots" in n
      ? n.slots +
        " slots · " +
        (n.service.kind === "fixed" ? n.service.ms : n.service.meanMs) +
        " ms"
      : "policy" in n
        ? n.policy
        : n.kind === "cache"
          ? n.capacity + " keys · " + n.ttl + " ms"
          : n.kind === "queue"
            ? n.capacity + " waiting slots"
            : n.kind === "fan"
              ? "Join " + n.join
              : n.kind === "bucket"
                ? n.refill + " tokens/s"
                : n.kind === "breaker"
                  ? n.threshold + " failures"
                  : "Workload";
  // Every indicator below is drawn from a measurement of the run on screen (m); with no run, only configuration shows.
  const util = m && m.slots ? m.utilization : null;
  const hot = util != null && util >= 0.9;
  const open = n.kind === "breaker" && m?.breaker === "open";
  const state = hot ? " hot" : open ? " open" : "";
  const refused =
    m && (m.counts.rejected ?? 0) > 0 ? (m.counts.rejected ?? 0) : 0;
  return (
    <div
      className={"infra " + n.kind + state}
      data-testid={"infra-" + n.id}
      style={
        peers.length
          ? {
              boxShadow: peers
                .map((p, i) => `0 0 0 ${2 + i * 2}px ${p.color}`)
                .join(","),
            }
          : undefined
      }
    >
      {peers.length > 0 && (
        <span className="peerTag" data-testid={"peer-on-" + n.id}>
          {peers.map((p) => p.name.split(" ")[0]).join(", ")}
        </span>
      )}
      {n.kind !== "source" && (
        <Handle
          type="target"
          position={Position.Left}
          id={n.kind === "worker" ? "consume" : "call"}
        />
      )}
      <div className="head">
        <span className="tile">
          <Glyph kind={n.kind} />
        </span>
        <span className="titles">
          <b>{names[n.kind]}</b>
          <code>{n.id}</code>
        </span>
      </div>
      <span className="cap">{caption}</span>
      {m && (
        <div className="gauge">
          {m.slots ? (
            <>
              <div className="line">
                <Pips total={m.slots} busy={m.active} />
                <strong>{fmt(util == null ? null : util * 100)}% busy</strong>
              </div>
              <Meter
                value={util ?? 0}
                tone={hot ? "hot" : ""}
                label={n.id + " utilization"}
              />
            </>
          ) : n.kind === "cache" ? (
            <>
              <div className="line">
                <span>{fmt(m.counts.hits ?? 0)} hits</span>
                <strong>
                  {m.hitRatio == null ? "–" : fmt(m.hitRatio * 100) + "% hit"}
                </strong>
              </div>
              <Meter value={m.hitRatio ?? 0} label={n.id + " hit ratio"} />
            </>
          ) : n.kind === "queue" ? (
            <>
              <div className="line">
                <span>{fmt(m.counts.acks ?? 0)} acked</span>
                <strong>
                  {m.queued}/{n.capacity} queued
                </strong>
              </div>
              <Meter
                value={n.capacity ? m.queued / n.capacity : 0}
                n={20}
                tone={refused ? "hot" : ""}
                label={n.id + " queue fill"}
              />
            </>
          ) : n.kind === "breaker" ? (
            <div className="line">
              <span>{fmt(m.counts.calls ?? 0)} calls</span>
              <strong className={"state " + m.breaker}>{m.breaker}</strong>
            </div>
          ) : n.kind === "balance" ? (
            <>
              <div className="line">
                <span>{fmt(m.counts.calls ?? 0)} calls</span>
              </div>
              <Split routes={m.routes} />
            </>
          ) : (
            <div className="line">
              <span>{fmt(m.counts.calls ?? 0)} calls</span>
            </div>
          )}
          {refused > 0 && (
            <span className="refused">{fmt(refused)} refused</span>
          )}
        </div>
      )}
      {ports(n.kind).map((port, i) => (
        <Handle
          key={port}
          id={port}
          type="source"
          title={port}
          className={"port-" + port}
          position={Position.Right}
          style={{ top: n.kind === "replicas" ? (i ? "70%" : "30%") : "50%" }}
        />
      ))}
    </div>
  );
}
const nodeTypes = { infra: Infra };
const choices: Record<string, string[]> = {
  policy: ["roundRobin", "weighted", "leastActive", "random", "hash"],
  join: ["all", "first"],
  kind: ["constant", "poisson", "burst", "ramp"],
};
function fields(obj: object, patch: (k: string, value: unknown) => void) {
  return Object.entries(obj).map(([k, v]) => {
    if ((["id", "kind"].includes(k) && "id" in obj) || Array.isArray(v))
      return null;
    if (typeof v === "object") {
      const exp = v.kind === "exponential";
      return (
        <div key={k} className="stack">
          <b>{k} distribution</b>
          <Pick
            title={k + " distribution"}
            value={v.kind}
            choices={[
              ["fixed", "Fixed"],
              ["exponential", "Exponential"],
            ]}
            onChange={(kind) =>
              patch(
                k,
                exp
                  ? { kind, ms: v.meanMs }
                  : { kind, meanMs: Math.max(0.001, v.ms) },
              )
            }
          />
          <Field
            title={k + (exp ? " mean" : "") + " ms"}
            value={exp ? v.meanMs : v.ms}
            max={3600000}
            min={exp ? 0.001 : 0}
            decimal
            onChange={(x) =>
              patch(
                k,
                exp ? { kind: v.kind, meanMs: +x } : { kind: v.kind, ms: +x },
              )
            }
          />
        </div>
      );
    }
    if (typeof v === "boolean")
      return (
        <label key={k}>
          <input type="checkbox" checked={v} onChange={() => patch(k, !v)} />{" "}
          {k}
        </label>
      );
    if (typeof v === "string")
      return choices[k] ? (
        <label key={k}>
          {k}
          <Pick
            title={k}
            value={v}
            choices={choices[k]!.map((x) => [x, x])}
            onChange={(x) => patch(k, x)}
          />
        </label>
      ) : null;
    const unit = [
      "duration",
      "warmup",
      "at",
      "ttl",
      "hit",
      "miss",
      "cooldown",
      "deadline",
      "timeout",
      "base",
      "cap",
      "delay",
    ].includes(k)
      ? "ms"
      : ["rate", "end", "refill"].includes(k)
        ? "/s"
        : ["failure", "writes", "jitter"].includes(k)
          ? "0–1"
          : "";
    return (
      <Field
        key={k}
        title={k}
        value={v}
        unit={unit}
        decimal
        max={4294967295}
        onChange={(x) => patch(k, +x)}
      />
    );
  });
}
function Panel({
  result: r,
  select,
}: {
  result: DistributedResult;
  select: (id: string) => void;
}) {
  const [tab, T] = useState("Overview"),
    [root, Q] = useState("");
  const v = r.window,
    events = r.trace.filter((e) => !root || String(e.root) === root);
  return (
    <section className="dock">
      <nav className="row tablist">
        {["Overview", "Stations", "Trace", "Accounting"].map((t) => (
          <button key={t} onClick={() => T(t)} aria-pressed={t === tab}>
            {t}
          </button>
        ))}
        <code className="push">
          {r.reason === "horizon"
            ? "Complete"
            : "Partial · " + (r.reason ?? "paused")}{" "}
          · {fmt(r.processed)} events · {fmt(r.now)} ms
        </code>
      </nav>
      <div className="panel">
        {tab === "Overview" ? (
          <>
            <Strip
              items={[
                { k: "Offered", v: fmt(r.offered), unit: "/s" },
                { k: "Success", v: fmt(r.throughput), unit: "/s" },
                { k: "Attempts started", v: fmt(r.physical), unit: "/s" },
                {
                  k: "Loss",
                  v: fmt(r.loss === null ? null : r.loss * 100),
                  unit: "%",
                  ...(r.loss ? { tone: "bad" as const } : {}),
                },
                { k: "P95", v: fmt(r.latency.p95Ms), unit: "ms" },
                { k: "In flight", v: fmt(r.stock.roots) },
                { k: "Outstanding jobs", v: fmt(r.stock.jobs) },
                { k: "Amplification", v: fmt(r.amplification), unit: "×" },
              ]}
            />
            <Provenance
              parts={[
                "Rates and latency: " +
                  fmt(r.elapsed) +
                  " ms observation window",
                "virtual time " + fmt(r.now) + " ms",
                fmt(r.processed) + " events",
                r.version,
                r.reason === "horizon"
                  ? "complete"
                  : "partial · " + (r.reason ?? "paused"),
                "seed " + r.manifest.seed,
              ]}
            />
            <div className="obs-grid">
              <div>
                <Panelhead
                  title="Success latency"
                  note="ms · observation window"
                />
                <LatencyBars
                  rows={[
                    { k: "mean", v: r.latency.meanMs },
                    { k: "P50", v: r.latency.p50Ms },
                    { k: "P95", v: r.latency.p95Ms },
                    { k: "P99", v: r.latency.p99Ms },
                    { k: "max", v: r.latency.maxMs },
                  ]}
                />
              </div>
              <div>
                <Panelhead title="Root outcomes" note="observation window" />
                <Outcomes
                  total={v.roots}
                  parts={[
                    { k: "success", v: v.success, tone: "ok" },
                    { k: "rejected", v: v.rejected, tone: "bad" },
                    { k: "failed", v: v.failed, tone: "warn" },
                    { k: "timed out", v: v.timedOut, tone: "info" },
                  ]}
                />
              </div>
              <div>
                <Panelhead
                  title="Utilization"
                  note="time-weighted · dashed line = 90 %"
                />
                <UtilBars
                  focus={select}
                  rows={r.components
                    .filter((m) => m.slots)
                    .map((m) => ({
                      id: m.id,
                      label: m.id,
                      value: m.utilization,
                    }))}
                />
              </div>
            </div>
            <p>
              {fmt(v.success)} successful · {fmt(v.rejected)} rejected ·{" "}
              {fmt(v.failed)} failed · {fmt(v.attempts)} attempts · mean job{" "}
              {fmt(r.meanJobMs)} ms · retries {fmt(v.retries)} · jobs acked{" "}
              {fmt(v.acked)} · dead letters {v.dead}. In-flight and outstanding
              counts are current.
            </p>
          </>
        ) : tab === "Stations" ? (
          <>
            <div className="obs-grid">
              <div>
                <Panelhead title="Mean wait" note="ms · observation window" />
                <LatencyBars
                  rows={r.components
                    .filter((m) => m.slots)
                    .map((m) => ({ k: m.id, v: m.meanWait }))}
                />
              </div>
              <div>
                <Panelhead title="Queue now" note="requests · instantaneous" />
                <LatencyBars
                  unit=""
                  rows={r.components
                    .filter((m) => m.slots)
                    .map((m) => ({ k: m.id, v: m.queued }))}
                />
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  {[
                    "Node",
                    "Busy",
                    "Queue",
                    "Util. %",
                    "Wait ms",
                    "Window events and routing",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.components.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <button onClick={() => select(m.id)}>{m.id}</button>
                    </td>
                    <td>{m.slots ? m.active + "/" + m.slots : "—"}</td>
                    <td>{m.slots ? m.queued : "—"}</td>
                    <td>
                      {fmt(m.utilization === null ? null : m.utilization * 100)}
                    </td>
                    <td>{fmt(m.meanWait)}</td>
                    <td style={{ whiteSpace: "normal" }}>
                      {Object.entries({
                        ...m.counts,
                        ...Object.fromEntries(
                          Object.entries(m.routes).map(([k, x]) => [
                            "→ " + k,
                            x,
                          ]),
                        ),
                      })
                        .map(([k, x]) => k + " " + fmt(x))
                        .join(" · ")}
                      {m.kind === "cache" &&
                        " · hit ratio " +
                          fmt(m.hitRatio, 4) +
                          " · live keys " +
                          m.liveKeys}
                      {m.kind === "breaker" && " · open ms " + fmt(m.openMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : tab === "Trace" ? (
          <>
            <div className="row">
              <input
                style={{ width: 170 }}
                type="search"
                placeholder="Root ID"
                aria-label="Root ID"
                value={root}
                onChange={(e) => Q(e.target.value)}
              />
              <small>
                First {r.trace.length} events · {fmt(r.omitted)} omitted ·
                showing up to 250 matching rows · virtual ms
              </small>
            </div>
            {(() => {
              const id = root || String(r.trace[0]?.root ?? "");
              const marks = r.trace
                .filter((e) => String(e.root) === id)
                .map((e) => ({ row: e.node, at: e.at, label: e.event }));
              return marks.length ? (
                <>
                  <Panelhead
                    title={"Request #" + id + " event timeline"}
                    note="virtual ms · one marker per recorded event"
                  />
                  <Timeline marks={marks} pick={select} />
                </>
              ) : null;
            })()}
            {events.slice(0, 250).map((e, i) => (
              <button
                className="pathRow"
                onClick={() => select(e.node)}
                key={i}
              >
                <code>{fmt(e.at, 4)} ms</code>
                <span>
                  #{e.root} · attempt {e.attempt} · key {e.key}
                </span>
                <span>
                  op {e.op} ← {e.parent}
                </span>
                <b style={{ paddingLeft: depth(r.trace, e.op) * 10 }}>
                  {e.node} · {e.event}
                </b>
              </button>
            ))}
          </>
        ) : (
          <pre>
            {JSON.stringify(
              {
                lifetime: r.counts,
                entering: r.initial,
                window: v,
                outstanding: r.stock,
                latency: r.latency,
                timeout: r.timeout,
                peakPending: r.peak,
              },
              null,
              2,
            )}
          </pre>
        )}
      </div>
    </section>
  );
}
function depth(trace: DistributedResult["trace"], id: number) {
  let i = 0;
  while (id && i < 12) {
    id = trace.find((x) => x.op === id)?.parent ?? 0;
    i++;
  }
  return i;
}
function CursorLayer({ peers }: { peers: Peer[] }) {
  const { x, y, zoom } = useViewport();
  return (
    <div className="cursors" aria-hidden>
      {peers
        .filter((p) => !p.self && p.cursor)
        .map((p) => (
          <div
            key={p.clientId}
            className="cursor"
            data-testid={"cursor-" + p.userId}
            style={{
              transform: `translate(${x + p.cursor!.x * zoom}px, ${y + p.cursor!.y * zoom}px)`,
              color: p.color,
              ["--peer" as string]: p.color,
            }}
          >
            <svg width="14" height="18" viewBox="0 0 14 18">
              <path d="M0 0l13 9-6 1-3 7z" fill="currentColor" />
            </svg>
            <span>{p.name}</span>
          </div>
        ))}
    </div>
  );
}
const plural = (n: number) => (n === 1 ? "component" : "components");
function Library({
  locked,
  hasSource,
  add,
}: {
  locked: boolean;
  hasSource: boolean;
  add: (kind: Kind) => void;
}) {
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const want = q.trim().toLowerCase();
  return (
    <div className="library">
      <input
        type="search"
        aria-label="Filter components"
        placeholder="Filter components"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {CATEGORIES.map((c) => {
        const kinds = c.kinds.filter(
          (k) =>
            !want ||
            names[k].toLowerCase().includes(want) ||
            c.label.toLowerCase().includes(want),
        );
        if (!kinds.length) return null;
        const open = !shut[c.id] || !!want;
        return (
          <section key={c.id} className="cat">
            <button
              className="cathead"
              aria-expanded={open}
              aria-controls={"cat-" + c.id}
              onClick={() => setShut({ ...shut, [c.id]: open })}
            >
              <ChevronDown className={open ? "" : "shut"} />
              {c.label}
              <small>
                {kinds.length} {plural(kinds.length)}
              </small>
            </button>
            {open && (
              <div id={"cat-" + c.id} className="items">
                {kinds.map((kind) => (
                  <button
                    key={kind}
                    className="item"
                    aria-label={names[kind]}
                    disabled={locked || (kind === "source" && hasSource)}
                    onClick={() => add(kind)}
                    title={
                      kind === "source" && hasSource
                        ? "A graph has one traffic source"
                        : "Add " + names[kind].toLowerCase()
                    }
                  >
                    <span className="tile">
                      <Glyph kind={kind} />
                    </span>
                    {names[kind]}
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
export function GraphStudio({
  collab,
  bar,
  banner,
  onOutcome,
}: {
  collab?: CollabState;
  bar?: ReactNode;
  banner?: ReactNode;
  /** Reports the latest result with whether it still matches the draft (collaboration archive flow). */
  onOutcome?: (
    o: { result: DistributedResult; stale: boolean; phase: string } | null,
  ) => void;
} = {}) {
  const [initial] = useState(init),
    [localDoc, set] = useState(initial.doc),
    [past, P] = useState<Doc[]>([]),
    [future, F] = useState<Doc[]>([]);
  const [notice, N] = useState(initial.error),
    [saved, S] = useState(true),
    [picked, pick] = useState("router"),
    [preset, presetId] = useState(() =>
      String(
        cases.findIndex(
          (_, i) =>
            JSON.stringify(distributedSchema.parse(scenario(i))) ===
            JSON.stringify(distributedSchema.parse(initial.doc.model)),
        ),
      ).replace("-1", ""),
    );
  const [result, R] = useState<DistributedResult>(),
    [info, I] = useState<Info>(),
    [phase, status] = useState("Idle");
  const col = useColors();
  const canvasEl = useRef<HTMLElement>(null);
  const [mini, setMini] = useState(() => {
    try {
      return localStorage.getItem("archflow.minimap") !== "off";
    } catch {
      return true;
    }
  });
  const [corner, setCorner] = useState<"br" | "tr" | "tl" | null>("br");
  const [left, L] = useState(true),
    [right, D] = useState(true),
    [blocks, B] = useState<Block[]>([]);
  const cursorAt = useRef(0);
  // The minimap sits in the first canvas corner where it covers no component, and hides itself if none is free.
  const place = () => {
    const c = canvasEl.current;
    if (!c) return;
    const box = c.getBoundingClientRect();
    const nodes = [...c.querySelectorAll(".react-flow__node")].map((e) =>
      e.getBoundingClientRect(),
    );
    const W = 168,
      H = 104,
      M = 12;
    const spots = {
      br: { l: box.right - W - M, t: box.bottom - H - M },
      tr: { l: box.right - W - M, t: box.top + 52 },
      tl: { l: box.left + M, t: box.top + M },
    } as const;
    const free = (["br", "tr", "tl"] as const).find((k) => {
      const s = spots[k];
      return !nodes.some(
        (r) =>
          r.right > s.l - 8 &&
          r.left < s.l + W + 8 &&
          r.bottom > s.t - 8 &&
          r.top < s.t + H + 8,
      );
    });
    setCorner(free ?? null);
  };
  useEffect(() => {
    if (!mini) return;
    const id = requestAnimationFrame(place);
    const ro = new ResizeObserver(() => requestAnimationFrame(place));
    if (canvasEl.current) ro.observe(canvasEl.current);
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
    };
  });
  const flow = useReactFlow(),
    file = useRef<HTMLInputElement>(null);
  const channel = useRef<{
    worker: Worker;
    session: string;
    id: number;
  } | null>(null);
  // A shared draft may be malformed (concurrent edits, hostile peer). The editor keeps the last well-formed
  // projection, goes read-only and says so; it never renders or runs a document that fails the editor schema.
  const lastGood = useRef<Doc | null>(null);
  const shared = useMemo(
    () => (collab?.doc ? docSchema.safeParse(collab.doc) : null),
    [collab?.doc],
  );
  if (shared?.success) lastGood.current = shared.data;
  const broken = !!collab && !!shared && !shared.success;
  const doc: Doc = collab
    ? ((shared?.success ? shared.data : lastGood.current) ?? localDoc)
    : localDoc;
  const viewer = collab?.role === "viewer" || broken;
  const g = doc.model,
    n = g.nodes.find((x) => x.id === picked),
    edgeIndex = Number(picked.split(":")[1]),
    edge = g.edges[edgeIndex];
  const running = ["Running", "Starting", "Paused", "Waiting"].includes(phase);
  const locked = running || viewer;
  const stale =
    !!result &&
    JSON.stringify(distributedSchema.parse(g)) !==
      JSON.stringify(result.manifest);
  useEffect(() => {
    onOutcome?.(result ? { result, stale, phase } : null);
  }, [result, stale, phase]);
  const problem = useMemo(() => {
    try {
      parseGraph(g);
      return "";
    } catch (e) {
      return String(e).slice(0, 220);
    }
  }, [g]);
  const fit = () => {
    setTimeout(
      () => void flow.fitView({ padding: FIT_PADDING, maxZoom: 1.25 }),
      100,
    );
  };
  // The results dock opening (or a side panel toggling) resizes the canvas after React commits, so a single timed
  // fit used the old size and left nodes under the dock. For a second after such a change, refit whenever the
  // canvas actually changes size; a later manual window resize keeps the user's zoom and position.
  const refitUntil = useRef(0);
  useEffect(() => {
    refitUntil.current = Date.now() + 1000;
    fit();
  }, [left, right, !!result]);
  useEffect(() => {
    const el = canvasEl.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (Date.now() < refitUntil.current)
        void flow.fitView({ padding: FIT_PADDING, maxZoom: 1.25 });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [flow]);
  useEffect(() => {
    if (collab) return;
    try {
      localStorage.setItem(key, JSON.stringify(doc));
      S(true);
    } catch {
      S(false);
    }
  }, [doc, !!collab]);
  const others = (collab?.peers ?? []).filter((p) => !p.self);
  useEffect(() => {
    collab?.setSelection(picked ? [picked] : []);
  }, [picked, !!collab]);
  useEffect(() => {
    B((old) =>
      g.nodes.map((item, i) => ({
        id: item.id,
        type: "infra",
        position: doc.layout.find((p) => p.id === item.id) ?? {
          x: i * 220,
          y: 0,
        },
        selected: picked === item.id,
        data: {
          n: item,
          m: stale
            ? undefined
            : result?.components.find((m) => m.id === item.id),
          peers: others.filter((p) => p.selection.includes(item.id)),
        },
        measured: old.find((o) => o.id === item.id)?.measured ?? {},
      })),
    );
  }, [doc, picked, result, stale, g, collab?.peers]);
  function halt() {
    channel.current?.worker.terminate();
    channel.current = null;
  }
  useEffect(() => halt, []);
  function reset() {
    halt();
    status("Idle");
    R(undefined);
    I(undefined);
    N("");
  }
  function send(kind: Control["kind"]) {
    const ch = channel.current;
    if (!ch) return;
    status("Waiting");
    ch.worker.postMessage({
      v: 2,
      id: ++ch.id,
      session: ch.session,
      kind,
      ...(kind === "init" ? { input: g } : {}),
    } satisfies Control);
  }
  function run(step = false) {
    if (problem) return;
    if (phase === "Paused") {
      send(step ? "step" : "resume");
      return;
    }
    reset();
    status("Starting");
    function fail(text: string) {
      halt();
      status("Worker error");
      N(text);
    }
    try {
      const worker = new Worker(
          new URL("./distributed.worker.ts", import.meta.url),
          { type: "module" },
        ),
        session = crypto.randomUUID();
      channel.current = { worker, session, id: 0 };
      let last = 0;
      worker.onerror = (e) => {
        if (worker === channel.current?.worker)
          fail(e.message || "Failed to load Worker");
      };
      worker.onmessage = ({ data: p }) => {
        if (
          worker !== channel.current?.worker ||
          p?.session !== session ||
          p.id <= last
        )
          return;
        if (p.v !== 2 || !Number.isInteger(p.id) || !p.info) {
          fail(String(p.error ?? "Invalid Worker response"));
          return;
        }
        last = p.id;
        I(p.info);
        if (p.kind === "ready") {
          send(step ? "step" : "resume");
          return;
        }
        if (p.result) {
          R(p.result);
          if (p.info.reason) {
            halt();
            status(
              p.kind === "horizon"
                ? "Completed"
                : p.kind === "cancelled"
                  ? "Cancelled"
                  : "Limited · " + p.kind,
            );
          } else status("Paused");
        } else {
          R(undefined);
          status("Running");
        }
      };
      send("init");
    } catch (e) {
      fail(String(e));
    }
  }
  function commit(next: Doc) {
    if (locked) return;
    try {
      const ok = docSchema.parse(next);
      if (collab) collab.commit(ok);
      else {
        set(ok);
        P([...past.slice(-49), doc]);
        F([]);
      }
      N("");
    } catch (e) {
      N(
        e instanceof z.ZodError
          ? e.issues[0]!.path.join(".") + " · " + e.issues[0]!.message
          : String(e),
      );
    }
  }
  function change(edit: (m: Graph) => void) {
    const copy = structuredClone(doc);
    edit(copy.model);
    commit(copy);
  }
  function choose(id: string) {
    pick(id);
    D(true);
  }
  function connect(from: string, to: string, port: Link["port"]) {
    change((m) => m.edges.push(wire(from, to, port)));
    choose(":" + g.edges.length);
  }
  function add(kind: Kind) {
    let i = 1;
    while (g.nodes.some((x) => x.id === kind + i)) i++;
    const id = kind + i,
      copy = structuredClone(doc);
    copy.model.nodes.push(component(kind, id));
    copy.layout.push({ id, ...placeNew(doc.layout) });
    commit(copy);
    choose(id);
    fit();
  }
  function del() {
    const copy = structuredClone(doc);
    copy.layout = copy.layout.filter((v) => v.id !== picked);
    copy.model.nodes = copy.model.nodes.filter((v) => v.id !== picked);
    copy.model.edges = copy.model.edges.filter(
      (e, i) => e.from !== picked && e.to !== picked && i !== edgeIndex,
    );
    commit(copy);
    pick("");
  }
  function undo(redo = false) {
    if (locked) return;
    if (collab) {
      if (redo) collab.redo();
      else collab.undo();
      pick("");
      return;
    }
    const next = redo ? future[0] : past.at(-1);
    if (!next) return;
    set(next);
    P(redo ? [...past, doc] : past.slice(0, -1));
    F(redo ? future.slice(1) : [doc, ...future]);
    pick("");
    fit();
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select")
      )
        return;
      if (e.key === "Delete" && picked && !locked) del();
      if (e.key === "Escape") pick("");
      if (e.key === "f") fit();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo(e.shiftKey);
      }
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  return (
    <Workspace
      id="graph"
      className="graph"
      explorerOpen={left}
      inspectorOpen={right}
      header={
        <>
          <Brand />
          <NavTabs
            current="distributed"
            lab="distributed"
            hide={collab ? ["serial", "distributed"] : []}
          />
          <i />
          <fieldset disabled={locked} hidden={!!collab}>
            <Pick
              title="Distributed example"
              value={preset}
              choices={[
                ["", "Custom graph"],
                ...cases.map((s, i) => [String(i), s] as const),
              ]}
              onChange={(v) => {
                if (locked) return;
                reset();
                presetId(v);
                const next = layout(scenario(v === "" ? 0 : +v));
                if (v === "") {
                  next.model.nodes.splice(1);
                  next.model.edges = [];
                  next.layout.splice(1);
                }
                commit(next);
                choose(next.model.nodes[1]?.id ?? "web");
                fit();
              }}
            />
          </fieldset>
          <Btn
            tip="Undo"
            disabled={locked || !(collab ? collab.canUndo : past.length)}
            onClick={() => undo()}
          >
            <Undo2 />
          </Btn>
          <Btn
            tip="Redo"
            disabled={locked || !(collab ? collab.canRedo : future.length)}
            onClick={() => undo(true)}
          >
            <Redo2 />
          </Btn>
          <div className="push row">
            <ThemeButton />
            {bar ?? <small>{saved ? "Saved locally" : "Unsaved"}</small>}
            <Btn
              tip="Import"
              disabled={locked || !!collab}
              onClick={() => file.current?.click()}
            >
              <Upload />
            </Btn>
            <input
              type="file"
              hidden
              ref={file}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  if (f.size > MAX_BYTES) throw Error("Maximum 256 KiB");
                  const next = read(await f.text());
                  commit(next);
                  presetId("");
                  pick("");
                  fit();
                } catch (err) {
                  N(
                    "Import a v2 graph or open Serial studio for v1. " +
                      String(err).slice(0, 110),
                  );
                }
              }}
            />
            <button onClick={() => save("graph", doc)}>
              <Download />
              Project
            </button>
            <button disabled={!!problem} onClick={() => save("experiment", g)}>
              Manifest
            </button>
            <button disabled={!result} onClick={() => save("result", result)}>
              Result
            </button>
          </div>
        </>
      }
      toolbar={
        <>
          <Btn tip="Library" onClick={() => L(!left)}>
            <PanelLeft />
          </Btn>
          <span className={"statuschip " + phase.toLowerCase()} role="status">
            <i aria-hidden="true" />
            {phase}
          </span>
          <small className="statusmeta">
            {info
              ? fmt(info.processed) +
                " events · " +
                fmt(info.now) +
                " ms virtual"
              : "Distributed v2"}
          </small>
          <div className="row push">
            <button onClick={() => choose("")}>Experiment</button>
            <Btn tip="Reset" onClick={reset}>
              <RotateCcw />
            </Btn>
            <Btn
              tip="Step"
              disabled={!!problem || (running && phase !== "Paused")}
              onClick={() => run(true)}
            >
              <StepForward />
            </Btn>
            {running && (
              <Btn tip="Cancel" onClick={() => send("cancel")}>
                <Square />
              </Btn>
            )}
            <button
              className="primary"
              disabled={
                !!problem || phase === "Starting" || phase === "Waiting"
              }
              onClick={() => (phase === "Running" ? send("pause") : run())}
            >
              {phase === "Running" ? (
                <>
                  <Pause />
                  Pause
                </>
              ) : (
                <>
                  <Play />
                  {phase === "Paused" ? "Resume" : "Run"}
                </>
              )}
            </button>
            <Btn tip="Inspector" onClick={() => D(!right)}>
              <PanelRight />
            </Btn>
          </div>
        </>
      }
      alerts={
        <>
          {banner}{" "}
          {(broken || notice || problem || stale) && (
            <div role="alert">
              {broken
                ? "The shared draft is malformed (" +
                  (shared && !shared.success
                    ? shared.error.issues[0]?.path.join(".")
                    : "") +
                  "). Showing the last valid state, read-only."
                : notice || problem || "Earlier run · configuration changed"}
              {notice && <button onClick={() => N("")}>Dismiss</button>}
            </div>
          )}
        </>
      }
      explorer={
        <>
          <h2 className="sectionHead row">Components</h2>
          <Library
            locked={locked}
            hasSource={g.nodes.some((n) => n.kind === "source")}
            add={add}
          />
        </>
      }
      inspector={
        <>
          <div className="right">
            <h2 className="sectionHead row">
              {n ? names[n.kind] : edge ? "Connection" : "Experiment"}
            </h2>
            <fieldset className="stack" disabled={locked} key={picked}>
              {n ? (
                <>
                  <code>{n.id}</code>
                  {fields(n, (k, v) =>
                    change((m) =>
                      Object.assign(m.nodes.find((x) => x.id === picked)!, {
                        [k]: v,
                      }),
                    ),
                  )}
                  {ports(n.kind).map((p) => (
                    <label key={p}>
                      Connect · {p}
                      <Pick
                        title={"Connect " + p}
                        value=""
                        choices={[
                          ["", "Choose target"],
                          ...g.nodes
                            .filter(
                              (x) =>
                                x !== n &&
                                x.kind !== "source" &&
                                (x.kind === "worker") === (p === "job"),
                            )
                            .map((x) => [x.id, x.id] as const),
                        ]}
                        onChange={(v) => {
                          if (v) connect(n.id, v, p);
                        }}
                      />
                    </label>
                  ))}
                  {g.edges.map((e, i) =>
                    e.from === n.id ? (
                      <button
                        key={i}
                        className="edgelink"
                        onClick={() => choose(":" + i)}
                      >
                        <span>{e.port}</span>
                        <span aria-hidden>→</span>
                        <b>{e.to}</b>
                      </button>
                    ) : null,
                  )}
                </>
              ) : edge ? (
                <>
                  <code>
                    {edge.from} → {edge.to}
                  </code>
                  <Pick
                    title="Output port"
                    value={edge.port}
                    choices={ports(
                      g.nodes.find((x) => x.id === edge.from)?.kind ?? "app",
                    ).map((p) => [p, p])}
                    onChange={(v) =>
                      change((m) =>
                        Object.assign(m.edges[edgeIndex]!, {
                          port: v,
                          input: v === "job" ? "consume" : "call",
                        }),
                      )
                    }
                  />
                  {fields(edge, (k, v) =>
                    change((m) =>
                      Object.assign(m.edges[edgeIndex]!, { [k]: v }),
                    ),
                  )}
                </>
              ) : null}
              {(n || edge) && (
                <div className="danger">
                  <h3>Danger zone</h3>
                  <button className="red" onClick={del}>
                    Delete selected
                  </button>
                </div>
              )}
              {(!picked || n?.kind === "source") && (
                <>
                  <h3>Workload</h3>
                  {fields({ seed: g.seed }, (_, v) =>
                    change((m) => (m.seed = Number(v))),
                  )}
                  {fields(g.workload, (k, v) =>
                    change((m) => Object.assign(m.workload, { [k]: v })),
                  )}
                  {g.workload.segments.map((seg, i) => (
                    <div className="stack" key={i}>
                      <h3>Segment {i + 1}</h3>
                      {fields(seg, (k, v) =>
                        change((m) =>
                          Object.assign(m.workload.segments[i]!, { [k]: v }),
                        ),
                      )}
                      {i > 0 && (
                        <button
                          onClick={() =>
                            change((m) => m.workload.segments.splice(i, 1))
                          }
                        >
                          Remove segment
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    onClick={() =>
                      change((m) =>
                        m.workload.segments.push({
                          ...m.workload.segments.at(-1)!,
                          at: Math.floor(
                            (m.workload.duration +
                              m.workload.segments.at(-1)!.at) /
                              2,
                          ),
                        }),
                      )
                    }
                  >
                    Add segment
                  </button>
                  <h3>Retries and deadlines</h3>
                  {fields(g.retry, (k, v) =>
                    change((m) => Object.assign(m.retry, { [k]: v })),
                  )}
                  {(["timeout", "failure", "open", "rejected"] as const).map(
                    (v) => (
                      <label key={v}>
                        <input
                          type="checkbox"
                          checked={g.retry.on.includes(v)}
                          onChange={() =>
                            change(
                              (m) =>
                                (m.retry.on = m.retry.on.includes(v)
                                  ? m.retry.on.filter((x) => x !== v)
                                  : [...m.retry.on, v]),
                            )
                          }
                        />{" "}
                        Retry {v}
                      </label>
                    ),
                  )}
                  <h3>Limits</h3>
                  {fields(g.limits, (k, v) =>
                    change((m) => Object.assign(m.limits, { [k]: v })),
                  )}
                </>
              )}
            </fieldset>
          </div>
        </>
      }
      dock={
        result ? (
          <Panel
            result={result}
            select={(id) => {
              if (!stale) choose(id);
            }}
          />
        ) : info ? (
          <EmptyState
            title={phase === "Running" ? "Run in progress" : "No result yet"}
          >
            Measured rates, latency and per-component results arrive when the
            run is paused or finishes. Nothing is estimated before then.
          </EmptyState>
        ) : null
      }
      status={
        <>
          <span>
            <b>{phase}</b>
          </span>
          <span>
            {info
              ? fmt(info.processed) +
                " events · " +
                fmt(info.now) +
                " ms virtual"
              : "Drag from an output port to connect · dashed links dispatch background jobs"}
          </span>
          <span className="sp">
            {g.nodes.length} components · {g.edges.length} links · seed {g.seed}
          </span>
          <span>{saved ? "saved locally" : "unsaved"}</span>
        </>
      }
    >
      <section
        className="canvas"
        ref={canvasEl}
        data-testid="canvas"
        onPointerMove={(e) => {
          if (!collab) return;
          const now = performance.now();
          if (now - cursorAt.current < 50) return;
          cursorAt.current = now;
          const p = flow.screenToFlowPosition({
            x: e.clientX,
            y: e.clientY,
          });
          collab.setCursor({ x: Math.round(p.x), y: Math.round(p.y) });
        }}
        onPointerLeave={() => collab?.setCursor(null)}
      >
        <ReactFlow<Block>
          nodes={blocks}
          nodeTypes={nodeTypes}
          nodesDraggable={!locked}
          nodesConnectable={!locked}
          deleteKeyCode={null}
          fitView
          minZoom={0.025}
          maxZoom={2}
          onNodesChange={(ch) => B((v) => applyNodeChanges(ch, v))}
          onNodeDragStop={(_, v) => {
            const copy = structuredClone(doc);
            Object.assign(copy.layout.find((p) => p.id === v.id)!, v.position);
            commit(copy);
          }}
          onConnect={(x) =>
            connect(x.source, x.target, x.sourceHandle as Link["port"])
          }
          onNodeClick={(_, v) => choose(v.id)}
          onPaneClick={() => pick("")}
          onEdgeClick={(_, e) => choose(e.id)}
          edges={g.edges.map((e, i) => ({
            id: ":" + i,
            source: e.from,
            target: e.to,
            sourceHandle: e.port,
            targetHandle: e.input,
            label: e.port === "next" ? e.delay + " ms" : e.port,
            selected: picked === ":" + i,
            style: {
              stroke:
                picked === ":" + i
                  ? col.accent
                  : e.port === "job"
                    ? col.ok
                    : col.edge,
              strokeDasharray: e.port === "job" ? "6 4" : "",
              strokeWidth: picked === ":" + i ? 2.4 : 1.8,
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: picked === ":" + i ? col.accent : col.edge,
              width: 16,
              height: 16,
            },
            labelStyle: { fill: col.muted, fontSize: 12 },
            labelBgStyle: { fill: col.panel, stroke: col.line },
            labelBgPadding: [6, 3] as [number, number],
            labelBgBorderRadius: 6,
          }))}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} size={1.2} color={col.dot} />
          <Controls showInteractive={false} />
          {mini && corner && (
            <MiniMap
              className={"minimap " + corner}
              position={
                corner === "br"
                  ? "bottom-right"
                  : corner === "tr"
                    ? "top-right"
                    : "top-left"
              }
              style={{
                // The inner svg takes its size from these; xyflow's default of 200x150 overflowed the 168x104 box.
                width: 168,
                height: 104,
                ...(corner === "tr" ? { marginTop: 52 } : {}),
              }}
              pannable
              zoomable
              ariaLabel="Architecture minimap"
              nodeColor={() => (col.theme === "dark" ? col.raised : col.dim)}
              nodeStrokeColor={col.dim}
              nodeStrokeWidth={2}
              maskColor={
                col.theme === "dark"
                  ? "rgba(8,9,12,.6)"
                  : "rgba(230,233,237,.62)"
              }
              bgColor={col.panel}
            />
          )}
          {collab && <CursorLayer peers={others} />}
        </ReactFlow>
        <div className="canvasbar">
          <button
            aria-pressed={mini && corner !== null}
            title={
              mini && corner === null
                ? "Minimap hidden: no free corner without covering a component"
                : "Show or hide the minimap"
            }
            onClick={() => {
              setMini(!mini);
              try {
                localStorage.setItem("archflow.minimap", mini ? "off" : "on");
              } catch {
                /* ignore */
              }
            }}
          >
            <MapIcon />
            Minimap
          </button>
          <button
            className="arrange"
            disabled={locked}
            onClick={() => {
              commit(layout(g));
              fit();
            }}
          >
            Arrange
          </button>
        </div>
      </section>
    </Workspace>
  );
}
