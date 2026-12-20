import { useState, useRef, useMemo, useEffect, useCallback } from "react";

import { useReactFlow } from "@xyflow/react";
import {
  Plus,
  Undo2,
  Redo2,
  Upload,
  Download,
  Play,
  Pause,
  StepForward,
  Square,
  RotateCcw,
  Keyboard,
  FolderOpen,
  Check,
  X,
  PanelLeft,
  PanelRight,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Boxes,
  Layers3,
  TrendingUp,
  DatabaseZap,
  ServerCog,
  Workflow,
  BookOpen,
  Settings2,
} from "lucide-react";

import {
  add,
  empty,
  example,
  history,
  imported,
  link,
  projects,
  remove,
  restore,
  revision,
  roles,
  save,
  scenarios,
  validate,
  type Document,
  type Kind,
  type Point,
} from "./editor";
import { MAX_BYTES } from "@archflow/contracts";
import { canonical, engineVersion } from "@archflow/simulation-engine";
import { Canvas } from "./Canvas";
import { Inspector } from "./Inspector";
import { Dock, type Tab } from "./Dock";
import { Tile, Btn, Dialog, Pick } from "./ui";
import { Workspace } from "./workspace";
import { Brand, NavTabs, ThemeButton } from "./shell";
import { useRun } from "./useRun";
import { idle } from "./protocol";
import { status } from "./metrics";
const symbols = [Layers3, DatabaseZap, TrendingUp, ServerCog, Workflow];
const descriptions = {
  client: "Generate incoming requests",
  app: "Process requests in parallel",
  sql: "Model a connection pool",
};
function initial() {
  try {
    const id = localStorage.getItem("archflow.current");
    if (id) return { id, doc: restore(localStorage, id), warning: "" };
  } catch {
    return {
      id: crypto.randomUUID(),
      doc: example(0),
      warning:
        "Could not restore the last project. Open another saved project or import a backup.",
    };
  }
  return { id: crypto.randomUUID(), doc: example(0), warning: "" };
}
function download(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
async function fingerprint(value: string) {
  const data = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(data)]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
export default function Studio() {
  const [init] = useState(initial);
  const [project, setProject] = useState<string>(init.id),
    [h, update] = useState(() => history(init.doc));
  const d = h.doc;
  const [ids, setIds] = useState<string[]>(() =>
    d.layout[1] ? [d.layout[1].id] : [],
  );
  const [dialog, open] = useState(""),
    [note, message] = useState(init.warning),
    [saved, setSaved] = useState(true);
  const [left, L] = useState(innerWidth > 940),
    [right, R] = useState(innerWidth > 850),
    [tab, T] = useState<Tab>("Workload"),
    [height, H] = useState(205);
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const flow = useReactFlow();
  const { run, live, pace, setPace, send, reset, start, pending } = useRun();
  const { issues, snapshot } = useMemo(() => validate(d), [d]);
  const stale = useMemo(
    () =>
      !!run.manifest &&
      JSON.stringify(snapshot) !== JSON.stringify(run.manifest),
    [snapshot, run.manifest],
  );
  const running = run.phase === "running",
    paused = run.phase === "paused";
  const locked = live;
  const fit = useCallback(() => {
    void flow.fitView({ padding: 0.1, maxZoom: 1.15, minZoom: 0.025 });
  }, [flow]);
  useEffect(() => {
    const t = setTimeout(fit, 100);
    return () => clearTimeout(t);
  }, [left, right, height, fit]);
  const resize = (v: number) =>
    H(v === 0 ? 0 : Math.max(140, Math.min(v, window.innerHeight * 0.6)));
  useEffect(() => {
    try {
      save(localStorage, project, d);
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }, [d, project]);
  useEffect(() => {
    const onResize = () => {
      if (innerWidth < 940) L(false);
      if (innerWidth < 850) R(false);
      H((n) => (n === 0 ? 0 : Math.min(n, innerHeight * 0.55)));
      setTimeout(fit, 100);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fit]);
  function change(fn: (doc: Document) => void) {
    const copy = structuredClone(d);
    try {
      fn(copy);
      if (locked && JSON.stringify(copy.model) !== JSON.stringify(d.model))
        throw Error("Stop or reset before editing the model.");
      update(revision(h, copy));
      message("");
    } catch (e) {
      message(String(e));
    }
  }
  function select(next: string[]) {
    setIds(next);
    if (next.length) {
      R(true);
      if (innerWidth <= 940) L(false);
    }
  }
  function focus(id: string) {
    if (stale && id) {
      message(
        "This result belongs to an earlier model. Undo the edit to highlight its components.",
      );
      return;
    }
    select(id ? [id] : []);
    R(true);
    if (id) void flow.fitView({ nodes: [{ id }], maxZoom: 1, padding: 0.2 });
  }
  function show(t: Tab) {
    T(t);
    if (!height || (height < 235 && t !== "Workload"))
      resize(t === "Traces" ? 320 : 270);
  }
  function load(doc: Document, key: string = crypto.randomUUID()) {
    if (live) return;
    reset();
    message("");
    open("");
    setProject(key);
    update(history(doc));
    setIds(doc.layout[1] ? [doc.layout[1].id] : []);
    T("Workload");
    H(205);
    setTimeout(fit, 90);
  }
  function addNode(k: Kind, p?: Point, copy = false) {
    if (locked) return;
    const last = d.layout.at(-1);
    const pt = p ?? { x: last ? last.x + 290 : 0, y: last?.y ?? 0 };
    change((doc) => {
      const id = add(
        doc,
        k,
        pt,
        copy
          ? doc.model.architecture.nodes.find((n) => n.id === ids[0])
          : undefined,
      );
      select([id]);
    });
    if (!p) setTimeout(fit, 80);
  }
  function connect(a: string, b: string) {
    change((doc) => {
      link(doc, a, b);
      select([a + ">" + b]);
    });
  }
  function del() {
    if (!locked && ids.length) {
      change((doc) => remove(doc, ids));
      setIds([]);
    }
  }
  function duplicate() {
    const n = d.model.architecture.nodes.find((n) => n.id === ids[0]);
    if (n && n.kind !== "client") addNode(n.kind, undefined, true);
  }
  function undo(action: "undo" | "redo") {
    if (!locked) {
      update(revision(h, action));
      setIds([]);
      message("");
    }
  }
  function execute(step = false) {
    if (pending || !snapshot) return;
    if (!live) {
      show(step ? "Events" : "Overview");
      start(d, step ? "step" : "run");
    } else if (running && !step) send("pause");
    else if (paused) send(step ? "step" : "resume");
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        dialog ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      const mod = e.ctrlKey || e.metaKey,
        k = e.key.toLowerCase();
      if (mod && k === "z") undo(e.shiftKey ? "redo" : "undo");
      else if (mod && k === "y") undo("redo");
      else if (mod && k === "d") duplicate();
      else if (k === "delete" || k === "backspace") del();
      else if (k === "escape") setIds([]);
      else if (k === "f" && !mod) fit();
      else if (k === "enter" && mod) execute();
      else if (
        k === "enter" &&
        e.target instanceof HTMLElement &&
        e.target.dataset.id
      )
        select([e.target.dataset.id]);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function projectsMenu() {
    try {
      setList(projects(localStorage));
    } catch {
      setList([]);
    }
    open("Projects");
  }

  const exportResult = async () => {
    const r = run.result;
    if (!r?.complete) return;
    try {
      download("simulation-result", {
        version: 1,
        result: r,
        fingerprint: await fingerprint(canonical(r)),
        runtime: navigator.userAgent,
        names: run.names,
      });
      open("");
    } catch (e) {
      message("Export failed. " + String(e));
      open("");
    }
  };
  return (
    <>
      <Workspace
        id="serial"
        explorerOpen={left}
        inspectorOpen={right}
        dockHeight={height}
        onDockHeight={resize}
        header={
          <>
            <Brand />
            <NavTabs current="serial" disabled={live} lab="serial" />
            <i />
            <Btn
              tip="Projects and examples"
              disabled={live}
              onClick={projectsMenu}
            >
              <FolderOpen />
            </Btn>
            <input
              className="project"
              key={project + d.name}
              aria-label="Project name"
              maxLength={80}
              defaultValue={d.name}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name)
                  change((doc) => {
                    doc.name = name;
                  });
                else e.target.value = d.name;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <Btn tip="Open projects" disabled={live} onClick={projectsMenu}>
              <ChevronDown />
            </Btn>
            <span className={"save row " + (!saved ? "red" : "")}>
              {saved ? (
                <>
                  <Check />
                  Saved locally
                </>
              ) : (
                "Unsaved · export a copy"
              )}
            </span>
            <div className="row push">
              <ThemeButton />
              <Btn
                tip="New project"
                disabled={live}
                onClick={() => load(empty())}
              >
                <Plus />
              </Btn>
              <Btn
                tip="Import JSON"
                disabled={live}
                onClick={() => file.current?.click()}
              >
                <Upload />
              </Btn>
              <input
                hidden
                ref={file}
                type="file"
                accept=".json,application/json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    if (f.size > MAX_BYTES)
                      throw Error("Import limit is 256 KiB.");
                    load(imported(await f.text()));
                  } catch (err) {
                    message("Import failed. " + String(err).slice(0, 260));
                  }
                }}
              />
              <Btn tip="Export" onClick={() => open("Export")}>
                <Download />
                <span className="wide">Export</span>
              </Btn>
              <i />
              <Btn
                tip="Undo (Ctrl+Z)"
                disabled={!h.past.length || locked}
                onClick={() => undo("undo")}
              >
                <Undo2 />
              </Btn>
              <Btn
                tip="Redo (Ctrl+Shift+Z)"
                disabled={!h.future.length || locked}
                onClick={() => undo("redo")}
              >
                <Redo2 />
              </Btn>
              <i />
              <Btn
                tip="Keyboard shortcuts and help"
                onClick={() => open("Studio guide")}
              >
                <Keyboard />
              </Btn>
            </div>
          </>
        }
        toolbar={
          <>
            {!left && (
              <Btn tip="Show library" onClick={() => L(true)}>
                <PanelLeft />
              </Btn>
            )}
            <div className={"state row " + run.phase} role="status">
              <u />
              {status(run.phase)}
            </div>
            <div className="row push">
              <fieldset disabled={live && !paused}>
                <Pick
                  title="Execution mode"
                  value={String(pace)}
                  choices={[
                    ["0", "Fast mode"],
                    ["450", "Visual · slow"],
                    ["100", "Visual · 10/s"],
                    ["25", "Visual · 40/s"],
                  ]}
                  onChange={(v) => setPace(+v)}
                />
              </fieldset>
              <Btn
                tip="Reset simulation"
                disabled={run.phase === "idle"}
                onClick={reset}
              >
                <RotateCcw />
              </Btn>
              <Btn
                tip="Step one event"
                disabled={!snapshot || pending || (live && !paused)}
                onClick={() => execute(true)}
              >
                <StepForward />
              </Btn>
              {live && (
                <Btn
                  tip="Cancel simulation"
                  disabled={pending}
                  onClick={() => send("cancel")}
                >
                  <Square />
                </Btn>
              )}
              <button
                className="primary"
                disabled={!snapshot || pending || (live && !running && !paused)}
                onClick={() => execute()}
              >
                {running ? <Pause /> : <Play fill="currentColor" />}
                {running ? "Pause" : paused ? "Resume" : "Run simulation"}
              </button>
              {!right && (
                <Btn tip="Show inspector" onClick={() => R(true)}>
                  <PanelRight />
                </Btn>
              )}
            </div>
          </>
        }
        alerts={
          <>
            {" "}
            {(note ||
              stale ||
              run.error ||
              (run.result && !run.result.complete && !live)) && (
              <div role="alert" className="notice row split">
                {note ||
                  run.error ||
                  (stale
                    ? "Earlier result · configuration changed. Rerun to update."
                    : "Incomplete experiment · " +
                      run.packet?.info.reason +
                      " " +
                      (run.packet?.info.error ?? ""))}
                {note && (
                  <Btn tip="Dismiss" onClick={() => message("")}>
                    <X />
                  </Btn>
                )}
              </div>
            )}
          </>
        }
        explorer={
          <>
            <div className="sectionHead row split">
              <h2>Components</h2>
              <Btn tip="Hide library" onClick={() => L(false)}>
                <PanelLeft />
              </Btn>
            </div>
            <div className="library">
              {(["client", "app", "sql"] as const).map((k) => (
                <button
                  className="libraryItem"
                  key={k}
                  aria-label={"Add " + roles[k]}
                  draggable={!locked}
                  disabled={locked}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("application/archflow", k);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => addNode(k)}
                >
                  <Tile kind={k} />
                  <span>
                    <b>{roles[k]}</b>
                    <small>{descriptions[k]}</small>
                  </span>
                  <GripVertical />
                </button>
              ))}
              <p>Drag to the canvas or click to add.</p>
            </div>
            <div className="examples">
              <h3>
                <Boxes />
                Examples
              </h3>
              {scenarios.map(([name, desc], i) => {
                const Icon = symbols[i]!;
                return (
                  <button
                    title={desc}
                    key={name}
                    disabled={live}
                    aria-pressed={d.name === name}
                    onClick={() => load(example(i))}
                  >
                    <Icon />
                    {name}
                  </button>
                );
              })}
            </div>
            <button className="guide" onClick={() => open("Studio guide")}>
              <BookOpen />
              Studio guide
              <ChevronRight />
            </button>
          </>
        }
        inspector={
          <>
            {" "}
            <Inspector
              doc={d}
              change={change}
              selection={ids}
              select={select}
              del={del}
              duplicate={duplicate}
              connect={connect}
              locked={locked}
            />
          </>
        }
        dock={
          <Dock
            doc={d}
            run={run}
            change={change}
            tab={tab}
            show={show}
            focus={focus}
            height={height}
            resize={resize}
            locked={locked}
            stale={stale}
          />
        }
        status={
          <>
            <span>
              <b>{status(run.phase)}</b>
            </span>
            <span className="sp">
              {d.name} · engine {engineVersion} · serial-v1
            </span>
          </>
        }
      >
        <Canvas
          doc={d}
          run={stale ? idle : run}
          selection={ids}
          select={select}
          change={change}
          issues={issues}
          addNode={addNode}
          connect={connect}
          fit={fit}
          locked={locked}
        />
      </Workspace>
      {dialog && (
        <Dialog title={dialog} close={() => open("")}>
          {dialog === "Projects" ? (
            <>
              <h3>Saved on this device</h3>
              {list.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    try {
                      load(restore(localStorage, p.id), p.id);
                    } catch {
                      message("Could not read this project.");
                      open("");
                    }
                  }}
                >
                  <FolderOpen />
                  {p.name}
                  {p.id === project ? " · current" : ""}
                </button>
              ))}
              <h3>Open example</h3>
              {scenarios.map(([name, desc], i) => (
                <button
                  className="exampleChoice"
                  key={name}
                  onClick={() => load(example(i))}
                >
                  {name}
                  <small>{desc}</small>
                </button>
              ))}
            </>
          ) : dialog === "Export" ? (
            <>
              <button
                onClick={() => {
                  download("project", d);
                  open("");
                }}
              >
                <Download />
                Editor project
              </button>
              <button
                disabled={!snapshot}
                onClick={() => {
                  download("manifest", snapshot);
                  open("");
                }}
              >
                <Download />
                Executable manifest
              </button>
              <button
                disabled={!run.result?.complete}
                onClick={() => void exportResult()}
              >
                <Download />
                Completed result {stale ? "(earlier run)" : ""}
              </button>
              <p>
                Project files include positions and names. Result files preserve
                the executed manifest and full-precision values.
              </p>
            </>
          ) : (
            <>
              <p>
                Add components, then drag an output dot to the next input or
                choose Connect to in the inspector. Only one serial path is
                supported.
              </p>
              <p>
                Fast mode samples batch endpoints. Visual mode plays individual
                events. Queue counts are instantaneous. Amber indicates full
                occupancy, a queue or at least 90% utilization. Red indicates
                observed rejections. A saturation signal requires a rejection or
                at least 95% utilization with a positive mean queue.
              </p>
              <p>
                Space + drag to pan · Shift + click to select multiple · F to
                fit · Delete to remove · Ctrl+D to duplicate · Escape clears
                selection · Ctrl+Z / Shift+Ctrl+Z to undo / redo · Ctrl+Enter to
                run, pause or resume.
              </p>
              <p>
                Simulated results depend on your model. No production
                performance is implied. Engine {engineVersion} · serial-v1 ·
                local storage only.
              </p>
              <button
                onClick={() => {
                  open("");
                  focus("");
                }}
              >
                <Settings2 />
                Experiment settings
              </button>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
