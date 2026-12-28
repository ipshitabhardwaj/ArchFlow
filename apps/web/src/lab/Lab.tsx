import { useState, useEffect, useMemo } from "react";
import { cases, scenario } from "@archflow/contracts";
import { Play, Copy, Trash2, FileDown } from "lucide-react";
import { example } from "../editor";
import {
  snapshot,
  trial,
  defaults,
  setup,
  model,
  optionsOf,
  decodeSpec,
  type Options,
  type Spec,
  type Trial,
  type Model,
  type Point,
} from "./model";
import { targets, sweep, type Range } from "./sweep";
import { Pool } from "./queue";
import { historyLoad, pack, persist } from "./storage";
import { Comparison, Capacity, Series, Traces, Detail } from "./Views";
import { demo, demos } from "./demos";
import { resilienceSuite, suites } from "./suites";
import { download, exportText, nameOf } from "./report";
import "./lab.css";
import { Workspace } from "../workspace";
import { Brand, NavTabs, ThemeButton } from "../shell";
import { Designer, Timeline } from "./Designer";
const tabs = [
  "Experiments",
  "Comparison",
  "Capacity planning",
  "Observability",
  "Trace explorer",
  "Help",
  "Resilience",
];
const empty: Range = { axis: "", mode: "list", text: "50,125,175,250" };
const live = (t: Trial) => ["queued", "running"].includes(t.status);
function studio(key: string) {
  if (key === "example") return model(example(0).model);
  if (key === "distributed" || key === "serial") {
    const doc = localStorage.getItem(
      key === "serial"
        ? "archflow.v1." + localStorage.getItem("archflow.current")
        : "archflow.graph.v2",
    );
    if (!doc) throw Error("Open and save a studio draft first");
    return model(JSON.parse(doc).model);
  }
  return model(scenario(Number(key)));
}
export default function Lab() {
  const [tab, T] = useState(0),
    [items, A] = useState<Trial[]>([]),
    [ids, B] = useState<string[]>([]),
    [msg, M] = useState(""),
    [bad, D] = useState<string[]>([]),
    [ready, R] = useState(false),
    [unsaved, U] = useState<string[]>([]);
  const [o, O] = useState<Options>(defaults),
    [seeds, S] = useState(defaults.seeds.join(",")),
    [src, H] = useState("2"),
    [m, V] = useState<Model>(() => studio("2")),
    [axes, X] = useState<Range[]>([]),
    [suite, J] = useState(7),
    [limit, L] = useState(1);
  const pool = useMemo(
    () =>
      new Pool((t) => {
        A((old) => old.map((x) => (x.id === t.id ? t : x)));
        if (!live(t)) {
          U((old) => [...old, t.id]);
          void pack(t)
            .then(persist)
            .then(() => U((old) => old.filter((id) => id !== t.id)))
            .catch((e) => M("Not saved. Export before closing. " + String(e)));
        }
      }),
    [],
  );
  function guard(fn: () => void) {
    try {
      M("");
      fn();
    } catch (e) {
      M(String(e));
    }
  }
  function source(key: string) {
    guard(() => {
      const next = studio(key);
      if (next.version === 1 && o.chaos)
        throw Error("Disable fault injection before switching to serial");
      V(next);
      H(key);
      X([]);
    });
  }
  useEffect(() => {
    const key = new URLSearchParams(location.search).get("source");
    if (key) source(key);
    void historyLoad()
      .then(({ runs, bad }) => {
        A(runs);
        D(bad);
        const last = runs[0];
        if (last) {
          O((v) => ({ ...v, project: last.projectId }));
          B([last.id]);
        }
      })
      .catch((e) => M("Local history unavailable. " + String(e)))
      .finally(() => R(true));
    return () => pool.dispose();
  }, [pool]);
  const list = useMemo(
    () => ids.flatMap((id) => items.find((t) => t.id === id) ?? []),
    [items, ids],
  );
  const project = items.filter((t) => t.projectId === o.project.trim()),
    a = list[0],
    running = items.filter(live);
  function submit(specs: Spec[], base?: Trial) {
    if (running.length + specs.length > 96) throw Error("Worker queue full");
    if (!ready || items.length + specs.length > 100)
      throw Error(
        "Wait for history or delete archived runs to stay within 100 records.",
      );
    const batch = specs.map(trial);
    A((prev) => [...batch, ...prev]);
    B([...(base ? [base.id] : []), ...batch.map((t) => t.id)]);
    pool.add(batch);
    T(base ? 1 : 0);
  }
  function edit(s: Spec) {
    O(optionsOf(s));
    V(s.manifest);
    S(s.seeds.join(","));
    H("copy");
    X([]);
    T(0);
  }
  function test(p: Point) {
    guard(() => {
      if (a)
        submit(
          sweep(a.spec, [
            { axis: p.axis, mode: "list", text: String(p.value) },
          ]),
          a,
        );
    });
  }
  function remove(id: string) {
    if (!confirm("Delete this local experiment permanently?")) return;
    void persist(id)
      .then(() => {
        A((old) => old.filter((t) => t.id !== id));
        D((old) => old.filter((k) => k !== id));
        B((old) => old.filter((k) => k !== id));
      })
      .catch((e) => M(String(e)));
  }
  const run = () =>
    guard(() => {
      const options = setup.parse({
        ...o,
        seeds: seeds.split(",").map((s) => (s.trim() ? Number(s) : NaN)),
      });
      submit(sweep(snapshot(m, options), axes));
    });
  const fields = {
    success: "Min success fraction",
    p95: "Max P95 ms",
    p99: "Max P99 ms",
    throughput: "Min success /s",
    rejection: "Max rejected fraction",
    timeouts: "Max timeout fraction",
    job: "Max mean job ms",
  };
  const replace = (i: number, v: Partial<Range>) =>
    X(axes.map((x, j) => (i === j ? { ...x, ...v } : x)));
  return (
    <Workspace
      id="lab"
      className="lab"
      header={
        <>
          <Brand />
          <NavTabs current="lab" />
          <span className="push">Local experiments</span>
          <ThemeButton />
        </>
      }
      toolbar={
        <div className="labtabs" role="group" aria-label="Experiment views">
          {tabs.map((name, i) => (
            <button key={name} aria-pressed={tab === i} onClick={() => T(i)}>
              {name}
            </button>
          ))}
        </div>
      }
      explorer={
        <div className="labside">
          <h3>Project</h3>
          <input
            aria-label="Project name"
            value={o.project}
            onChange={(e) => {
              O({ ...o, project: e.target.value });
              B([]);
            }}
          />
          <select
            aria-label="Saved projects"
            value={o.project}
            onChange={(e) => {
              const project = e.target.value;
              O({ ...o, project });
              B(
                items
                  .filter((t) => t.projectId === project)
                  .slice(0, 1)
                  .map((t) => t.id),
              );
            }}
          >
            {[...new Set([o.project, ...items.map((t) => t.projectId)])].map(
              (v) => (
                <option key={v}>{v}</option>
              ),
            )}
          </select>
          <div className="line">
            <h3>History · {project.length}</h3>
            <button onClick={() => B([])}>Clear selection</button>
          </div>
          <p>First selection sets the baseline. Click a name to inspect it.</p>
          {project.map((t) => (
            <div key={t.id} className="hist" data-selected={ids.includes(t.id)}>
              <input
                type="checkbox"
                aria-label={"Compare " + nameOf(t.spec)}
                checked={ids.includes(t.id)}
                onChange={(e) =>
                  B(
                    e.target.checked
                      ? [...ids, t.id]
                      : ids.filter((id) => id !== t.id),
                  )
                }
              />
              <button
                className="item"
                onClick={() => {
                  B([t.id]);
                  T(0);
                }}
              >
                {nameOf(t.spec)}
                <small>
                  {ids[0] === t.id ? "Baseline · " : ""}
                  {t.status} {t.reps.length}/{t.spec.seeds.length}
                  {unsaved.includes(t.id) ? " · unsaved" : ""}
                </small>
              </button>
              {live(t) ? (
                <button onClick={() => pool.cancel(t.id)}>Stop</button>
              ) : (
                <button
                  aria-label={"Delete " + t.id}
                  disabled={unsaved.includes(t.id)}
                  onClick={() => remove(t.id)}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
          {bad.map((id) => (
            <button key={id} onClick={() => remove(id)}>
              Delete corrupt {id}
            </button>
          ))}
        </div>
      }
      status={
        <>
          <span>
            <b>{list.length}</b> selected
          </span>
          <span>{running.length} queued or running</span>
          <span className="sp">
            {project.length} runs in {o.project} · local storage only
          </span>
        </>
      }
    >
      <article key={tab}>
        <div className="content">
          {msg && (
            <p role="alert" className="warn">
              {msg}
            </p>
          )}
          <div className="line">
            <span role="status">
              {ready
                ? list.length +
                  " selected · " +
                  list.filter((t) => !live(t)).length +
                  " stopped · " +
                  running.length +
                  " queued or running"
                : "Loading history"}
            </span>
            {running.length > 0 && (
              <button onClick={() => pool.cancel()}>Cancel all</button>
            )}
            {a && (
              <>
                {["json", "csv", "html"].map((ext) => (
                  <button
                    key={ext}
                    onClick={() =>
                      guard(() => download(exportText(list, ext), ext))
                    }
                  >
                    <FileDown />
                    {ext.toUpperCase()}
                  </button>
                ))}
              </>
            )}
          </div>
          {tab === 0 ? (
            <>
              <section className="cfgsection">
                <div className="line">
                  <h2>New experiment</h2>
                  <label className="load">
                    Import configuration
                    <input
                      type="file"
                      accept=".json"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file)
                          try {
                            if (file.size > 300000)
                              throw Error("File too large");
                            edit(decodeSpec(JSON.parse(await file.text())));
                          } catch (e) {
                            M(String(e));
                          }
                      }}
                    />
                  </label>
                </div>
                <div className="cfg-grid">
                  <fieldset className="cfg">
                    <legend>Run</legend>
                    <div className="fields">
                      <label>
                        Experiment name
                        <input
                          value={o.name}
                          onChange={(e) => O({ ...o, name: e.target.value })}
                        />
                      </label>
                      <label>
                        Architecture
                        <select
                          value={src}
                          onChange={(e) => source(e.target.value)}
                        >
                          {src === "copy" && (
                            <option value="copy">Copied snapshot</option>
                          )}
                          <option value="serial">Serial draft</option>
                          <option value="distributed">Distributed draft</option>
                          <option value="example">Serial example</option>
                          {cases.map((name, i) => (
                            <option key={i} value={i}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Seeds · {seeds.split(",").length} runs
                        <input
                          aria-label="Seeds"
                          value={seeds}
                          onChange={(e) => S(e.target.value)}
                        />
                      </label>
                      <label>
                        Observation interval ms
                        <input
                          type="number"
                          value={o.interval}
                          onChange={(e) =>
                            O({ ...o, interval: +e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Worker limit
                        <select
                          value={limit}
                          onChange={(e) => {
                            pool.limit = +e.target.value;
                            L(+e.target.value);
                          }}
                        >
                          {[1, 2, 3].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </fieldset>
                  <div className="wide">
                    {m.version === 2 && (
                      <Designer
                        g={m}
                        p={o.chaos}
                        change={(chaos) => O({ ...o, chaos })}
                      />
                    )}
                  </div>
                  <fieldset className="cfg">
                    <legend>Service objectives · all seeds must pass</legend>
                    <div className="fields">
                      {Object.entries(fields).map(([k, title]) => (
                        <label key={k}>
                          {title}
                          <input
                            type="number"
                            step="any"
                            value={o.slo[k as keyof Options["slo"]] ?? ""}
                            placeholder="Off"
                            onChange={(e) =>
                              O({
                                ...o,
                                slo: {
                                  ...o.slo,
                                  [k]:
                                    e.target.value === ""
                                      ? undefined
                                      : +e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                    <p>
                      Success is required. Use fractions from 0 to 1. Job delay
                      and timeout require distributed models.
                    </p>
                  </fieldset>
                  <fieldset className="cfg">
                    <legend>Resource cost · user assumptions</legend>
                    <label>
                      <input
                        type="checkbox"
                        checked={!!o.cost}
                        onChange={(e) =>
                          O({
                            ...o,
                            cost: e.target.checked
                              ? {
                                  instance: 0,
                                  slot: 0,
                                  sql: 0,
                                  key: 0,
                                  worker: 0,
                                }
                              : null,
                          })
                        }
                      />{" "}
                      Include modeled costs
                    </label>
                    {o.cost && (
                      <div className="fields">
                        {Object.entries(o.cost).map(([k, v]) => (
                          <label key={k}>
                            {k}
                            <input
                              type="number"
                              value={v}
                              onChange={(e) =>
                                O({
                                  ...o,
                                  cost: { ...o.cost!, [k]: +e.target.value },
                                })
                              }
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </fieldset>
                </div>
                <fieldset className="cfg sweep">
                  <legend>Parameter sweep · up to two parameters</legend>
                  {axes.map((r, i) => (
                    <div className="line" key={i}>
                      <label>
                        Parameter {i + 1}
                        <select
                          value={r.axis}
                          onChange={(e) => replace(i, { axis: e.target.value })}
                        >
                          {targets(m).map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Spacing
                        <select
                          value={r.mode}
                          onChange={(e) => replace(i, { mode: e.target.value })}
                        >
                          {["list", "linear", "log"].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {r.mode === "list" ? "Values" : "Start, end, count"}
                        <input
                          value={r.text}
                          onChange={(e) => replace(i, { text: e.target.value })}
                        />
                      </label>
                      <button onClick={() => X(axes.filter((_, j) => j !== i))}>
                        Remove
                      </button>
                    </div>
                  ))}
                </fieldset>
                <div className="line runbar">
                  <button className="primary" disabled={!ready} onClick={run}>
                    <Play />
                    {axes.length ? "Run sweep" : "Run experiment"}
                  </button>
                  <button
                    disabled={axes.length >= 2}
                    onClick={() =>
                      X([
                        ...axes,
                        {
                          ...empty,
                          axis: targets(m).find(
                            (k) => !axes.some((x) => x.axis === k),
                          )!,
                        },
                      ])
                    }
                  >
                    + Sweep parameter
                  </button>
                </div>
              </section>
              <div className="line demos">
                <label>
                  Reproducible suites
                  <select value={suite} onChange={(e) => J(+e.target.value)}>
                    {demos.map(([name], i) => (
                      <option key={name} value={i}>
                        {name}
                      </option>
                    ))}
                    <optgroup label="Resilience">
                      {suites.map((name, i) => (
                        <option key={name} value={100 + i}>
                          {name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                <button
                  disabled={!ready}
                  onClick={() =>
                    guard(() =>
                      submit(
                        suite >= 100
                          ? resilienceSuite(suite - 100, o.project)
                          : demo(suite, o.project),
                      ),
                    )
                  }
                >
                  Run suite
                </button>
                <p>Preset inputs · seeds 42, 43, 44</p>
              </div>
              {a && (
                <>
                  <div className="line">
                    <button onClick={() => edit(a.spec)}>
                      <Copy />
                      Duplicate & edit
                    </button>
                    <button onClick={() => guard(() => submit([a.spec], a))}>
                      Replay
                    </button>
                    <button
                      onClick={() =>
                        download(JSON.stringify(a.spec, null, 2), "json")
                      }
                    >
                      Save configuration
                    </button>
                  </div>
                  <Detail t={a} key={a.id} test={test} />
                </>
              )}
            </>
          ) : tab === 5 ? (
            <section>
              <h2>Working with experiments</h2>
              <p>
                Name a project and baseline. Choose a saved studio draft or an
                example. Each submission freezes its own model. Save a
                configuration to transfer it. Reports preserve evidence. This
                browser stores stopped experiments locally. Export before
                clearing browser data.
              </p>
              <p>
                Duplicate a baseline and add a sweep parameter with one value
                for a controlled variant. For capacity, sweep rate. Use
                comma-separated seeds, 1–30 distinct integers. Up to 24 points
                and 96 replications per submission. Coalescing uses 0 or 1.
              </p>
              <p>
                Select history entries in order. Compare per-run means with 95%
                t intervals. Percentiles are never pooled. Check rejection and
                censoring alongside successful latency. Inspect the first seed
                under Observability and Trace explorer. Sampled traces may be
                partial.
              </p>
              <p>
                Horizon stops without draining. Results depend on model
                assumptions. Costs use your coefficients per configured
                resource. These simulations do not predict production
                performance.
              </p>
            </section>
          ) : !a ? (
            <section className="emptyState" data-testid="lab-empty">
              <h2>Nothing to show yet</h2>
              <p>
                Select an experiment or run a suite to inspect its evidence.
              </p>
              <button className="primary" onClick={() => T(0)}>
                Go to Experiments
              </button>
            </section>
          ) : tab === 1 ? (
            <Comparison list={list} />
          ) : tab === 2 ? (
            <Capacity list={list} />
          ) : tab === 3 ? (
            <Series t={a} key={a.id} />
          ) : tab === 6 ? (
            <Timeline t={a} key={a.id} />
          ) : (
            <Traces t={a} key={a.id} />
          )}
        </div>
      </article>
    </Workspace>
  );
}
