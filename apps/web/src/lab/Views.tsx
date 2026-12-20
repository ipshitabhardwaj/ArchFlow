import { diff } from "./diff";
import { useState } from "react";
import { assess, capacity, pareto, verdict } from "./analysis";
import { nameOf } from "./report";
import { diagnose } from "./diagnose";
import { labels, times, type Key, type Point, type Trial } from "./model";
import { keys, summary, comparable, compare, stats } from "./stats";
import { roots } from "./trace";
export const f = (n: number | null | undefined) =>
  n == null ? "—" : Number(n.toPrecision(5)).toString();
function selector(label: string, k: Key, set: (key: Key) => void) {
  return (
    <label>
      {label}
      <select value={k} onChange={(e) => set(e.target.value as Key)}>
        {keys.map((x) => (
          <option value={x} key={x}>
            {labels[x]}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Comparison({ list }: { list: Trial[] }) {
  const [x, X] = useState<Key>("cost"),
    [y, Y] = useState<Key>("throughput");
  const a = list[0]!,
    points = pareto(list, x, y);
  const maxX = Math.max(1, ...(points ?? []).map((p) => p.x)),
    maxY = Math.max(1, ...(points ?? []).map((p) => p.y));
  return (
    <>
      <h2>Comparison</h2>
      {list.some((t) => t.spec.chaos) && (
        <p className="warn">
          Resilience metrics use the configured bin criteria. Missing recovery
          is censored. Inspect valid counts.{" "}
          {list.some(
            (t) =>
              JSON.stringify(t.spec.chaos?.faults) !==
              JSON.stringify(a.spec.chaos?.faults),
          )
            ? "Fault schedules differ. Effects are confounded."
            : "Same scheduled faults."}{" "}
          Paired seeds align external arrivals only.
        </p>
      )}
      <p>
        First selected run is the baseline. Values are replication means.
        Differences use full, comparable samples. CI uses paired differences for
        shared seeds. — means undefined.
      </p>
      {list.some((t) => !comparable(a, t)) && (
        <p className="warn">
          Different workloads, windows, source IDs or engines. Paired inference
          and cross-group ranking disabled.
        </p>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Metric</th>
              {list.map((t, i) => (
                <th key={t.id}>
                  {i + 1} · {nameOf(t.spec)}
                  <br />
                  {t.status} · SLO {verdict(t)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k}>
                <td>{labels[k]}</td>
                {list.map((t) => {
                  const d = compare(a, t, k),
                    s = summary(t, k);
                  return (
                    <td key={t.id}>
                      {f(s.mean)} <small>n {s.valid}</small>
                      {t !== a && d.delta != null && (
                        <small>
                          Δ {f(d.delta)} ({f(d.percent)}%) · paired{" "}
                          {f(d.paired.mean)} n {d.paired.valid} · 95%{" "}
                          {d.paired.ci?.map(f).join(" … ") ?? "—"}
                        </small>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > 1 && (
        <section className="cfgdiff">
          <h3>Configuration differences from baseline</h3>
          {list.slice(1).map((t, i) => {
            const rows = diff(
              {
                manifest: a.spec.manifest,
                workload: undefined,
                options: {
                  ...a.spec,
                  manifest: undefined,
                  project: undefined,
                  name: undefined,
                },
              },
              {
                manifest: t.spec.manifest,
                workload: undefined,
                options: {
                  ...t.spec,
                  manifest: undefined,
                  project: undefined,
                  name: undefined,
                },
              },
            );
            return (
              <details key={t.id} open={i === 0}>
                <summary>
                  {i + 2} · {nameOf(t.spec)} · {rows.length} difference
                  {rows.length === 1 ? "" : "s"}
                </summary>
                {rows.length ? (
                  <table className="diff">
                    <thead>
                      <tr>
                        <th>Setting</th>
                        <th>Baseline</th>
                        <th>This run</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((c) => (
                        <tr key={c.path} className={c.kind}>
                          <td>{c.path}</td>
                          <td>{c.from ?? "—"}</td>
                          <td>{c.to ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p>Identical architecture and options.</p>
                )}
              </details>
            );
          })}
        </section>
      )}
      <details>
        <summary>Component comparison · completed replication means</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Variant</th>
                <th>Component</th>
                <th>Mean utilization</th>
                <th>Mean depth</th>
                <th>Mean wait ms</th>
                <th>Local refusals</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) =>
                t.reps[0]?.stations.map((c) => {
                  const rows = t.reps
                    .filter((r) => r.status === "completed")
                    .map((r) => r.stations.find((s) => s.id === c.id));
                  return (
                    <tr key={t.id + "/" + c.id}>
                      <td>{nameOf(t.spec)}</td>
                      <td>
                        {c.id} · {c.kind}
                      </td>
                      {(["util", "mean", "wait", "full"] as const).map((k) => (
                        <td key={k}>
                          {f(stats(rows.map((v) => v?.[k] ?? null)).mean)}
                        </td>
                      ))}
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
      </details>
      <h3>Pareto frontier</h3>
      <div className="line">
        {selector("Minimize", x, X)}
        {selector("Maximize", y, Y)}
      </div>
      {!points?.length ? (
        <p>
          Choose two distinct metrics with complete results and matching
          assumptions. Cost requires coefficients.
        </p>
      ) : (
        <>
          <svg className="plot" viewBox="0 0 640 195">
            <path
              d="M50 10V165H600"
              style={{ stroke: "var(--dim)" }}
              fill="none"
            />
            <text x="6" y="14">
              {f(maxY)}
            </text>
            <text x="40" y="185">
              0
            </text>
            <text x="565" y="185">
              {f(maxX)}
            </text>
            {points.map((p) => (
              <g
                key={p.id}
                transform={
                  "translate(" +
                  (50 + (p.x / maxX) * 550) +
                  "," +
                  (165 - (p.y / maxY) * 145) +
                  ")"
                }
              >
                <circle
                  r="5"
                  style={{ fill: p.front ? "var(--ok)" : "var(--muted)" }}
                />
                <text x="8" y="3">
                  {list.findIndex((t) => t.id === p.id) + 1}
                </text>
              </g>
            ))}
          </svg>
          <p>
            Mint marks nondominated points. Overlapping values share a position.
          </p>
          {points.map((p) => (
            <p key={p.id}>
              {list.findIndex((t) => t.id === p.id) + 1} · {f(p.x)} / {f(p.y)} ·{" "}
              {p.front ? "Nondominated" : "Dominated"}
            </p>
          ))}
        </>
      )}
      {list.map((t) => (
        <details key={t.id}>
          <summary>{nameOf(t.spec)} · replication statistics</summary>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Metric",
                    "Valid / planned",
                    "Mean",
                    "Median",
                    "SD",
                    "Min",
                    "Max",
                    "95% t interval",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {keys.map((k) => {
                  const s = summary(t, k);
                  return (
                    <tr key={k}>
                      <td>{labels[k]}</td>
                      <td>
                        {s.valid}/{t.spec.seeds.length}
                      </td>
                      {[s.mean, s.median, s.sd, s.min, s.max].map((v, i) => (
                        <td key={i}>{f(v)}</td>
                      ))}
                      <td>{s.ci?.map(f).join(" … ") ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </>
  );
}
export function Capacity({ list }: { list: Trial[] }) {
  const groups = capacity(list);
  return (
    <>
      <h2>Capacity planning</h2>
      <p>
        Run a rate sweep under Experiments. Each group fixes architecture, seed
        set, workload shape and objectives. These are discrete tests. A higher
        passing load does not imply all lower loads pass.
      </p>
      {!groups.length && (
        <p>Requires constant or Poisson traffic in one segment.</p>
      )}
      {groups.map((g) => {
        const t = list.find((t) => t.id === g.points[0]!.id)!;
        return (
          <section key={t.id}>
            <h3>
              {t.spec.name} ·{" "}
              {t.spec.axes
                .filter((x) => x.axis !== "rate")
                .map((x) => x.axis + "=" + x.value)
                .join(", ")}
            </h3>
            <p>{JSON.stringify(t.spec.slo)} · all seeds</p>
            <div className="numbers">
              {[
                ["Highest pass", g.highest],
                ["Next tested", g.next],
                ["First failure", g.firstFail],
                ["First rejection", g.onset],
              ].map(([k, v]) => (
                <div key={k}>
                  {k}
                  <strong>{f(v as number | null)} /s</strong>
                </div>
              ))}
            </div>
            {g.reversal && (
              <p className="warn">Nonmonotone outcomes observed</p>
            )}
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Load /s",
                      "SLO",
                      "Success /s",
                      "P95 ms",
                      "Peak mean queue",
                      "Rejections",
                      "Max utilization",
                      "Trend vs previous",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {g.points.map((p, i) => {
                    const prev = g.points[i - 1],
                      flags: string[] = [];
                    if ((p.busy ?? 0) >= 0.9) flags.push("busy ≥90%");
                    if (
                      prev &&
                      p.load > prev.load &&
                      [p, prev].every(
                        (v) => v.status === "pass" || v.status === "fail",
                      )
                    ) {
                      if (
                        p.throughput != null &&
                        prev.throughput != null &&
                        p.throughput - prev.throughput <
                          0.1 * (p.load - prev.load)
                      )
                        flags.push("plateau");
                      if (
                        p.depth != null &&
                        prev.depth != null &&
                        p.depth > prev.depth
                      )
                        flags.push("queue ↑");
                      if (p.p95 != null && prev.p95 != null && p.p95 > prev.p95)
                        flags.push("P95 ↑");
                    }
                    return (
                      <tr key={p.id}>
                        <td>{p.load}</td>
                        <td data-verdict={p.status}>{p.status}</td>
                        {[
                          p.throughput,
                          p.p95,
                          p.depth,
                          p.rejection,
                          p.busy,
                        ].map((v, j) => (
                          <td key={j}>{f(v)}</td>
                        ))}
                        <td>{flags.join(" · ")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </>
  );
}
export function Detail({ t, test }: { t: Trial; test: (p: Point) => void }) {
  const [index, set] = useState(0),
    r = t.reps[index] ?? t.reps[0];
  const findings = r ? diagnose(t.spec, r) : [];
  return (
    <section>
      <h2>
        {nameOf(t.spec)} <span data-verdict={verdict(t)}>SLO {verdict(t)}</span>
      </h2>
      <p>
        {t.spec.engine} · {t.created} · {t.status} ·{" "}
        {t.reps.filter((x) => x.status === "completed").length} complete /{" "}
        {t.spec.seeds.length} ·{" "}
        {
          t.reps.filter((x) => x.status === "limited" || x.status === "failed")
            .length
        }{" "}
        limited or failed
      </p>
      <p>{t.error}</p>
      <details>
        <summary>Immutable configuration</summary>
        <pre>{JSON.stringify(t.spec, null, 2)}</pre>
      </details>
      {r && (
        <>
          <h3>Replications</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Seed</th>
                  <th>Stop</th>
                  <th>SLO</th>
                  {keys.map((k) => (
                    <th key={k}>{labels[k]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.reps.map((rep, i) => (
                  <tr key={rep.seed}>
                    <td>
                      <button aria-pressed={r === rep} onClick={() => set(i)}>
                        {rep.seed}
                      </button>
                    </td>
                    <td>{rep.reason}</td>
                    <td>{assess(t.spec.slo, rep)}</td>
                    {keys.map((k) => (
                      <td key={k}>{f(rep.metrics[k])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Seed {r.seed} · {r.events} events · {r.identity}
          </p>
          <h3>Components · seed {r.seed}</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Component",
                    "Busy / slots",
                    "Utilization",
                    "Queue now",
                    "Mean depth",
                    "Mean wait ms",
                    "Admitted",
                    "Refused",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.stations.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.id} · {c.kind}
                    </td>
                    <td>{c.slots ? c.active + " / " + c.slots : "—"}</td>
                    <td>{f(c.util)}</td>
                    <td>{c.depth}</td>
                    <td>{f(c.mean)}</td>
                    <td>{f(c.wait)}</td>
                    <td>{c.admitted}</td>
                    <td>{c.full}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Bottleneck evidence</h3>
          <p>
            Root cause undetermined. Test hypotheses against this run with the
            same seed set.
          </p>
          {findings.map((v, i) => (
            <div className="finding" key={i}>
              <b>
                {v.id} · {v.title}
              </b>
              <p>{v.evidence}</p>
              {v.test && t.status === "completed" && (
                <button onClick={() => test(v.test!)}>
                  Test {v.test.axis} = {v.test.value}
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
export function Series({ t }: { t: Trial }) {
  const [metric, set] = useState("completed"),
    [node, N] = useState(0);
  const r = t.reps[0],
    points = r?.series ?? [],
    { duration, warm } = times(t.spec.manifest);
  const labels = {
    completed: "Successful exits · cumulative",
    generated: "Arrivals · cumulative",
    timeouts: "Logical timeouts · cumulative",
    rejected: "Rejections · cumulative",
    retries: "Retries · cumulative",
    jobs: "Outstanding jobs",
    active: "Operations (v1 roots)",
    busy: "Busy slots",
    depth: "Queue depth",
    util: "Utilization since warm-up",
    keys: "Live cache entries",
    mode: "Breaker state",
  };
  const get = (p: (typeof points)[number]) => {
    const c = p.stations[node];
    return metric in p
      ? p[metric as "completed"]
      : (c?.[metric as "depth"] as number | string | null);
  };
  const max = Math.max(1, ...points.map((p) => Number(get(p)) || 0));
  return (
    <>
      <h2>Observability</h2>
      <p>
        First seed · {points.length} samples ·{" "}
        {r?.cut ? "interval expanded to fit retention" : "requested interval"} ·
        warm-up {warm} ms. Gauges sampled before events at each tick. Blank
        values are undefined. V1 has no retries, jobs, timeouts, cache or
        breakers.
      </p>
      <div className="line">
        <label>
          Signal
          <select value={metric} onChange={(e) => set(e.target.value)}>
            {Object.entries(labels).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Component
          <select value={node} onChange={(e) => N(+e.target.value)}>
            {points[0]?.stations.map((c, i) => (
              <option value={i} key={i}>
                {c.id}
              </option>
            ))}
          </select>
        </label>
      </div>
      {metric !== "mode" && (
        <svg className="plot" viewBox="0 0 640 190">
          <rect
            x="50"
            y="10"
            width={(560 * warm) / duration}
            height="150"
            style={{ fill: "var(--raised)" }}
          />
          <path
            d="M50 10V160H610"
            style={{ stroke: "var(--dim)" }}
            fill="none"
          />
          <text x="4" y="15">
            {f(max)}
          </text>
          <text x="47" y="180">
            0
          </text>
          <text x="610" textAnchor="end" y="180">
            {duration} ms
          </text>
          {points.map((p) => {
            const v = get(p);
            return typeof v === "number" ? (
              <circle
                key={p.at}
                cx={50 + (560 * p.at) / duration}
                cy={160 - (145 * v) / max}
                r="3"
                style={{ fill: "var(--ok)" }}
              >
                <title>
                  {f(p.at)} ms · {f(v)}
                </title>
              </circle>
            ) : null;
          })}
        </svg>
      )}
      <table>
        <thead>
          <tr>
            <th>Virtual ms</th>
            <th>Observed</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.at}>
              <td>{f(p.at)}</td>
              <td>{get(p) ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
export function Traces({ t }: { t: Trial }) {
  const [filter, F] = useState("all"),
    [slow, S] = useState(50),
    [id, I] = useState(0);
  const r = t.reps[0],
    groups = roots(r?.trace ?? [], filter, slow),
    g = groups.find((x) => x.id === id) ?? groups[0];
  const start = g?.events[0]?.at ?? 0,
    span = (g?.events.at(-1)?.at ?? 0) - start || 1;
  return (
    <>
      <h2>Trace explorer</h2>
      <p>
        First seed · retained prefix only. Missing requests or terminal events
        may be outside the sample. {r?.omitted ?? 0} known omitted rows.
      </p>
      <div className="line">
        <label>
          Filter
          <select value={filter} onChange={(e) => F(e.target.value)}>
            {[
              "all",
              "slow",
              "rejected",
              "failed",
              "timedOut",
              "partial",
              "success",
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Slow ≥ ms
          <input
            type="number"
            value={slow}
            onChange={(e) => S(+e.target.value)}
          />
        </label>
        <label>
          Request
          <select value={g?.id ?? ""} onChange={(e) => I(+e.target.value)}>
            {groups.map((x) => (
              <option value={x.id} key={x.id}>
                #{x.id} · {x.outcome} · {f(x.elapsed)} ms
              </option>
            ))}
          </select>
        </label>
      </div>
      {!g ? (
        <p>No matching retained requests</p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Virtual ms",
                  "Attempt",
                  "Parent → op",
                  "Node",
                  "Event",
                  "Relative event position",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {g.events.map((e, i) => (
                <tr key={i}>
                  <td>{f(e.at)}</td>
                  <td>{e.attempt}</td>
                  <td>
                    {e.parent} → {e.op}
                  </td>
                  <td>{e.node}</td>
                  <td>{e.event}</td>
                  <td>
                    <div className="track">
                      <i
                        style={{ left: (100 * (e.at - start)) / span + "%" }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
