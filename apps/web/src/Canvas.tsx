import { memo, useEffect, useState, useCallback } from "react";
import {
  ReactFlow,
  Background,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  useViewport,
  applyNodeChanges,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
  type OnNodesChange,
} from "@xyflow/react";
import {
  Minus,
  Plus,
  Scan,
  Map as MapIcon,
  ArrowRight,
  MousePointer2,
  Hand,
  CheckCircle2,
  AlertTriangle,
  LayoutGrid,
} from "lucide-react";
import { Tile, Btn } from "./ui";
import { useColors } from "./theme";
import { Meter } from "./infra";
import { roles, fmt, type Document, type Point, type Kind } from "./editor";
import type { RunData } from "./protocol";
type Item = Document["model"]["architecture"]["nodes"][number];
type Block = Node<
  { model: Item; name: string; doc: Document; run: RunData; invalid: boolean },
  "block"
>;
const Unit = memo(function Unit({ id, data }: NodeProps<Block>) {
  const { model: n, doc, run, invalid } = data;
  const w = doc.model.workload;
  const g = run.packet?.gauges.find((c) => c.id === id);
  const c = run.result?.components.find((c) => c.id === id);
  const ev =
    (run.phase === "running" || run.phase === "paused") &&
    run.packet?.events.findLast((e) => e.nodeId === id);
  const loaded = g && g.active === g.capacity;
  const status = invalid
    ? "Unlinked"
    : g?.rejections
      ? "Rejected"
      : g?.depth
        ? "Queued"
        : loaded
          ? "Full"
          : g?.active
            ? "Active"
            : run.packet
              ? "Idle"
              : "";
  const rows =
    n.kind === "client"
      ? [
          ["Arrival rate", fmt(w.ratePerSecond, 3) + " req/s"],
          ["Pattern", w.arrivals === "poisson" ? "Poisson" : "Constant"],
        ]
      : [
          [
            n.kind === "app" ? "Workers" : "Connections",
            n.kind === "app" ? n.workers : n.connections,
          ],
          [
            "Service",
            n.service.kind === "fixed"
              ? n.service.ms + " ms"
              : n.service.meanMs + " ms avg",
          ],
        ];
  return (
    <div
      className={"unit " + n.kind + (invalid ? " invalid" : "")}
      data-testid={"node-" + id}
    >
      {n.kind !== "client" && <Handle type="target" position={Position.Left} />}
      <header>
        <Tile kind={n.kind} />
        <div>
          <b title={data.name}>{data.name}</b>
          <small>{id}</small>
        </div>
      </header>
      <div className="spec">
        {rows.map(([k, v]) => (
          <div key={k} className="row split">
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      {(run.packet || invalid) && (
        <div
          className={
            "gauge " +
            (invalid || g?.rejections
              ? "red"
              : loaded || g?.depth || (c?.utilization ?? 0) >= 0.9
                ? "amber"
                : "")
          }
        >
          <b>
            {invalid
              ? "Unlinked"
              : n.kind === "client"
                ? fmt(run.packet?.info.global.generated) + " generated"
                : ev
                  ? ev.kind
                  : status}
          </b>
          {g && (
            <span>
              {g.active}/{g.capacity} · Q {g.depth}
            </span>
          )}
          {g && g.capacity > 0 && (
            <Meter
              value={g.active / g.capacity}
              n={12}
              tone={g.rejections || loaded ? "hot" : ""}
              label={id + " in-flight over capacity"}
            />
          )}
          {!g && ev && <span>{ev.kind}</span>}
        </div>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
});
function Wire(p: EdgeProps) {
  const [path, x, y] = getBezierPath(p);
  return (
    <>
      <BaseEdge
        id={p.id}
        path={path}
        markerEnd={p.markerEnd ?? ""}
        style={{
          stroke: p.selected ? "var(--accent)" : "var(--edge)",
          strokeWidth: p.selected ? 2.5 : 1.6,
        }}
      />
      {p.animated && (
        <circle className="packet" r="4" style={{ fill: "var(--accent)" }}>
          <animateMotion
            key={String(p.data?.seq)}
            dur=".5s"
            path={path}
            repeatCount="1"
            fill="freeze"
          />
        </circle>
      )}
      <EdgeLabelRenderer>
        <span
          className={"latency nodrag nopan" + (p.selected ? " chosen" : "")}
          style={{
            transform:
              "translate(-50%,-130%) translate(" + x + "px," + y + "px)",
          }}
          onClick={() => {
            const fn = p.data?.select;
            if (typeof fn === "function") fn();
          }}
        >
          {p.label}
        </span>
      </EdgeLabelRenderer>
    </>
  );
}
const nodeTypes = { block: Unit },
  edgeTypes = { wire: Wire };
function Tools({
  toggle,
  map,
  fit,
}: {
  toggle: () => void;
  map: boolean;
  fit: () => void;
}) {
  const flow = useReactFlow(),
    { zoom } = useViewport();
  return (
    <div className="canvasTools row">
      <Btn tip="Zoom out" onClick={() => void flow.zoomOut()}>
        <Minus />
      </Btn>
      <span>{Math.round(zoom * 100)}%</span>
      <Btn tip="Zoom in" onClick={() => void flow.zoomIn()}>
        <Plus />
      </Btn>
      <i />
      <Btn tip="Fit architecture (F)" onClick={fit}>
        <Scan />
      </Btn>
      <Btn tip="Toggle minimap" aria-pressed={map} onClick={toggle}>
        <MapIcon />
      </Btn>
    </div>
  );
}
type Props = {
  doc: Document;
  run: RunData;
  selection: string[];
  select: (s: string[]) => void;
  change: (f: (d: Document) => void) => void;
  issues: { text: string; id?: string }[];
  addNode: (k: Kind, p: Point) => void;
  connect: (a: string, b: string) => void;
  fit: () => void;
  locked: boolean;
};
export function Canvas({
  doc,
  run,
  selection,
  select,
  change,
  issues,
  addNode,
  connect,
  fit,
  locked,
}: Props) {
  const [pan, setPan] = useState(false);
  const col = useColors();
  const flow = useReactFlow();
  const [nodes, setNodes] = useState<Block[]>([]);
  const { nodes: models, edges: links } = doc.model.architecture;
  useEffect(() => {
    setNodes((old) =>
      models.map((n) => {
        const v = doc.layout.find((v) => v.id === n.id)!;
        const prior = old.find((o) => o.id === n.id);
        return {
          ...prior,
          id: n.id,
          type: "block",
          position: prior?.dragging ? prior.position : { x: v.x, y: v.y },
          selected: selection.includes(n.id),
          ariaLabel: roles[n.kind] + " " + n.id,
          data: {
            doc,
            name: v.name,
            model: n,
            run,
            invalid: issues.some((q) => q.id === n.id),
            runId: n.id,
          },
        };
      }),
    );
  }, [doc, selection, run, issues, models, col.edge]);
  const changes: OnNodesChange<Block> = useCallback(
    (ch) => setNodes((old) => applyNodeChanges(ch, old)),
    [],
  );
  const edges: Edge[] = links.map((e) => {
    const id = e.from + ">" + e.to;
    const event = run.packet?.events.findLast(
      (ev) => ev.kind === "routed" && ev.nodeId === e.from,
    );
    return {
      id,
      source: e.from,
      target: e.to,
      type: "wire",
      selected: selection.includes(id),
      label: fmt(e.delayMs, 4) + " ms",
      ariaLabel: e.from + " to " + e.to,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: col.edge,
      },
      animated: !!event && run.phase === "running",
      data: { seq: event?.sequence, select: () => select([id]) },
    };
  });
  return (
    <section
      className="canvas"
      aria-label="Architecture canvas"
      onKeyDownCapture={(e) => {
        const id =
          e.target instanceof HTMLElement
            ? e.target.closest<HTMLElement>(".react-flow__node")?.dataset.id
            : undefined;
        if (
          !id ||
          !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        const delta = e.shiftKey ? 40 : 10;
        change((d) => {
          for (const item of d.layout)
            if (
              item.id === id ||
              (selection.includes(id) && selection.includes(item.id))
            ) {
              if (e.key === "ArrowUp") item.y -= delta;
              if (e.key === "ArrowDown") item.y += delta;
              if (e.key === "ArrowLeft") item.x -= delta;
              if (e.key === "ArrowRight") item.x += delta;
            }
        });
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        e.preventDefault();
        const kind = e.dataTransfer.getData("application/archflow") as Kind;
        if (["client", "sql", "app"].includes(kind)) {
          const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
          addNode(kind, { x: p.x - 100, y: p.y - 64 });
        }
      }}
    >
      <ReactFlow<Block>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={changes}
        minZoom={0.025}
        maxZoom={2}
        nodesConnectable={!locked}
        panOnDrag={pan ? true : [1, 2]}
        selectionOnDrag={!pan}
        multiSelectionKeyCode="Shift"
        deleteKeyCode={null}
        onPaneClick={() => select([])}
        onNodeClick={(e, n) =>
          select(
            e.shiftKey
              ? selection.includes(n.id)
                ? selection.filter((id) => id !== n.id)
                : selection.concat(n.id)
              : [n.id],
          )
        }
        onSelectionEnd={() =>
          requestAnimationFrame(() =>
            select(
              flow
                .getNodes()
                .filter((n) => n.selected)
                .map((n) => n.id),
            ),
          )
        }
        onEdgeClick={(_, e) => select([e.id])}
        onNodeDragStop={(_, n, group) =>
          change((d) => {
            for (const moved of group.length ? group : [n])
              Object.assign(
                d.layout.find((v) => v.id === moved.id)!,
                moved.position,
              );
          })
        }
        onConnect={(e) => connect(e.source, e.target)}
        onInit={() => setTimeout(fit, 100)}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={21} size={1.15} color={col.dot} />
        {doc.minimap && models.length > 0 && (
          <MiniMap<Block>
            style={{ width: 168, height: 104 }}
            zoomable
            pannable
            nodeColor={(n) =>
              n.data.model.kind === "sql"
                ? col.warn
                : n.data.model.kind === "app"
                  ? col.info
                  : col.ok
            }
            maskColor={
              col.theme === "dark"
                ? "rgba(8,9,12,.62)"
                : "rgba(230,233,237,.66)"
            }
            bgColor={col.panel}
            nodeBorderRadius={5}
          />
        )}
      </ReactFlow>
      <div className="canvasHead row">
        <div className="toolbox row">
          <Btn
            tip="Select and move"
            aria-pressed={!pan}
            onClick={() => setPan(false)}
          >
            <MousePointer2 />
          </Btn>
          <Btn tip="Pan canvas" aria-pressed={pan} onClick={() => setPan(true)}>
            <Hand />
          </Btn>
          <i />
          <Btn
            tip="Arrange in flow order"
            onClick={() => {
              change((d) => {
                let id = d.model.workload.source;
                const order = new Set<string>();
                while (id && !order.has(id)) {
                  order.add(id);
                  id = links.find((l) => l.from === id)?.to ?? "";
                }
                d.layout.forEach((v) => order.add(v.id));
                for (const v of d.layout) {
                  v.x = [...order].indexOf(v.id) * 290;
                  v.y = 0;
                }
              });
              setTimeout(fit, 60);
            }}
          >
            <LayoutGrid />
          </Btn>
        </div>
        <div className={"valid row " + (issues.length ? "warn" : "")}>
          {issues.length ? (
            <>
              <AlertTriangle />
              {issues.length} {issues.length === 1 ? "issue" : "issues"}
            </>
          ) : (
            <>
              <CheckCircle2 />
              Valid architecture
            </>
          )}
        </div>
      </div>
      {issues.length > 0 && (
        <div className="errors" role="alert">
          {issues.slice(0, 3).map((q, i) => (
            <button key={i} onClick={() => select(q.id ? [q.id] : [])}>
              {q.text}
              <ArrowRight />
            </button>
          ))}
        </div>
      )}
      {!models.length && (
        <div className="blank">Add a traffic source to start building.</div>
      )}
      <Tools
        fit={fit}
        map={doc.minimap}
        toggle={() =>
          change((d) => {
            d.minimap = !d.minimap;
          })
        }
      />
    </section>
  );
}
