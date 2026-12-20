import { useState, useRef, useEffect, useMemo, type ReactNode } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  Background,
  Controls,
  MarkerType,
  useReactFlow,
  useViewport,
  type NodeProps,
  type Node,
  applyNodeChanges,
} from "@xyflow/react";
import {
  Server,
  Database,
  GitFork,
  Shuffle,
  Layers3,
  ListOrdered,
  Cloud,
  Shield,
  Power,
  UsersRound,
  Workflow,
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
} from "lucide-react";
import { z } from "zod";
import {
  scenario,
  cases,
  graphNode,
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
import type { CollabState, Peer } from "./collab/useCollab";
// Subpath import: placement has no Yjs dependency, so the local studio does not pull the collaboration runtime in.
import { placeNew } from "@archflow/collab/placement";
import { fmt } from "./editor";
import "./distributed.css";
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
const icons = {
  source: UsersRound,
  app: Server,
  balance: Shuffle,
  cache: Layers3,
  sql: Database,
  replicas: Workflow,
  queue: ListOrdered,
  worker: Server,
  external: Cloud,
  bucket: Shield,
  breaker: Power,
  fan: GitFork,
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
        y: (row.indexOf(n) - (row.length - 1) / 2) * 176,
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
  const Icon = icons[n.kind];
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
  return (
    <div
      className={"infra " + n.kind}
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
      <div className="row">
        <Icon />
        <b>{names[n.kind]}</b>
      </div>
      <code>{n.id}</code>
      <span>{caption}</span>
      {m && (
        <strong>
          {n.kind === "cache"
            ? fmt(m.counts.hits ?? 0) + " hits"
            : n.kind === "queue"
              ? fmt(m.counts.acks ?? 0) + " acked"
              : n.kind === "breaker"
                ? m.breaker
                : m.slots
                  ? fmt(m.utilization == null ? null : m.utilization * 100) +
                    "% busy"
                  : fmt(m.counts.calls ?? 0) + " calls"}
        </strong>
      )}
      {ports(n.kind).map((port, i) => (
        <Handle
          key={port}
          id={port}
          type="source"
          title={port}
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
            <div className="stats">
              {Object.entries({
                "Offered /s": r.offered,
                "Success /s": r.throughput,
                "Attempts started /s": r.physical,
                "Loss %": r.loss === null ? null : r.loss * 100,
                "In flight": r.stock.roots,
                "P95 ms": r.latency.p95Ms,
                Retries: v.retries,
                "Timed out": v.timedOut,
                "Jobs acked": v.acked,
                "Outstanding jobs": r.stock.jobs,
              }).map(([k, x]) => (
                <div key={k}>
                  <span>{k}</span>
                  <strong>{fmt(x)}</strong>
                </div>
              ))}
            </div>
            <p>
              Measured {fmt(r.elapsed)} ms · {fmt(v.success)} successful ·{" "}
              {fmt(v.rejected)} rejected · {fmt(v.failed)} failed ·{" "}
              {fmt(v.attempts)} attempts · {fmt(r.amplification)}× · mean job{" "}
              {fmt(r.meanJobMs)} ms · dead letters {v.dead} · in-flight and
              outstanding counts are current.
            </p>
          </>
        ) : tab === "Stations" ? (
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
                        Object.entries(m.routes).map(([k, x]) => ["→ " + k, x]),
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
            }}
          >
            <svg width="14" height="18" viewBox="0 0 14 18">
              <path d="M0 0l13 9-6 1-3 7z" fill="currentColor" />
            </svg>
            <span style={{ background: p.color }}>{p.name}</span>
          </div>
        ))}
    </div>
  );
}
export function GraphStudio({
  collab,
  bar,
  onOutcome,
}: {
  collab?: CollabState;
  bar?: ReactNode;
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
  const [left, L] = useState(true),
    [right, D] = useState(true),
    [blocks, B] = useState<Block[]>([]);
  const cursorAt = useRef(0);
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
    setTimeout(() => void flow.fitView({ padding: 0.13, maxZoom: 1.25 }), 100);
  };
  useEffect(() => {
    fit();
  }, [left, right, !!result]);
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
    <main className="graph">
      <header className="top row">
        <div className="brand row">
          <Workflow />
          ArchFlow
        </div>
        {!collab && (
          <a className="link" href="./">
            Serial studio
          </a>
        )}
        <a className="link" href="?lab&source=distributed">
          Experiments
        </a>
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
      </header>
      <div className="workspace">
        {left && (
          <aside className="left">
            <h2 className="sectionHead row">Infrastructure</h2>
            <div className="library">
              {graphNode.options.map((opt) => {
                const kind = opt.shape.kind.value,
                  Icon = icons[kind];
                return (
                  <button
                    key={kind}
                    disabled={
                      locked ||
                      (kind === "source" &&
                        g.nodes.some((n) => n.kind === kind))
                    }
                    onClick={() => add(kind)}
                  >
                    <Icon />
                    {names[kind]}
                  </button>
                );
              })}
            </div>
          </aside>
        )}
        <div className="middle">
          <div className="commands row">
            <Btn tip="Library" onClick={() => L(!left)}>
              <PanelLeft />
            </Btn>
            <strong role="status">{phase}</strong>
            <small>
              {info ? fmt(info.processed) + " events" : "Distributed v2"}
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
          </div>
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
          <section
            className="canvas"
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
                Object.assign(
                  copy.layout.find((p) => p.id === v.id)!,
                  v.position,
                );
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
                      ? "white"
                      : e.port === "job"
                        ? "#55d7ba"
                        : "#818cf8",
                  strokeDasharray: e.port === "job" ? "6 4" : "",
                  strokeWidth: 2,
                },
                markerEnd: { type: MarkerType.ArrowClosed, color: "#919bff" },
                labelStyle: { fill: "#d9ddff", fontSize: 13 },
                labelBgStyle: { fill: "#181d2b" },
              }))}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={20} color="#363d51" />
              <Controls showInteractive={false} />
              {collab && <CursorLayer peers={others} />}
            </ReactFlow>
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
          </section>
        </div>
        {right && (
          <aside className="inspector">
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
                        <button key={i} onClick={() => choose(":" + i)}>
                          {e.port} → {e.to}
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
                  <button className="red" onClick={del}>
                    Delete selected
                  </button>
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
          </aside>
        )}
      </div>
      {result ? (
        <Panel
          result={result}
          select={(id) => {
            if (!stale) choose(id);
          }}
        />
      ) : (
        <div className="hint row">
          {info
            ? fmt(info.now) +
              " ms · " +
              fmt(info.counts.roots) +
              " roots · " +
              fmt(info.stock.jobs) +
              " jobs outstanding"
            : "Drag from an output or select a connection in the inspector. Dashed links dispatch background jobs."}
        </div>
      )}
    </main>
  );
}
