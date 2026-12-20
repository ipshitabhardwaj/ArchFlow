import type { ReactNode } from "react";

/**
 * Observability building blocks shared by the Serial and Distributed docks.
 * Every component renders only values passed in from engine observations; none
 * interpolates, smooths or invents data. A missing value renders as an em dash.
 */
const dash = "—";
const num = (v: number | null | undefined, digits = 3) =>
  v == null || !Number.isFinite(v)
    ? dash
    : Math.abs(v) >= 1000
      ? Math.round(v).toLocaleString("en-US")
      : String(Number(v.toPrecision(digits)));

export type Metric = {
  k: string;
  v: string;
  unit?: string;
  tone?: "bad" | "warn";
};

/** One dense strip of summary metrics (replaces a grid of cards). */
export function Strip({ items }: { items: Metric[] }) {
  return (
    <dl className="obs-strip">
      {items.map((m) => (
        <div key={m.k} className={m.tone ?? ""}>
          <dt>{m.k}</dt>
          <dd>
            {m.v}
            {m.v !== dash && m.unit && <small>{m.unit}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Where the numbers come from: window, units and run identity. */
export function Provenance({
  parts,
}: {
  parts: (string | false | null | undefined)[];
}) {
  return <p className="obs-prov">{parts.filter(Boolean).join(" · ")}</p>;
}

export function Panelhead({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="obs-head">
      <b>{title}</b>
      {note && <small>{note}</small>}
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="obs-empty" role="status">
      {icon}
      <b>{title}</b>
      {children && <small>{children}</small>}
    </div>
  );
}

/** Latency percentiles on one shared linear scale starting at 0. */
export function LatencyBars({
  rows,
  unit = "ms",
}: {
  rows: { k: string; v: number | null | undefined }[];
  unit?: string;
}) {
  const max = Math.max(0, ...rows.map((r) => r.v ?? 0));
  return (
    <figure className="obs-chart" aria-label={"Latency in " + unit}>
      {rows.map((r) => (
        <div key={r.k} className="obs-bar">
          <span>{r.k}</span>
          <i>
            <u
              style={{
                width: r.v == null || !max ? 0 : (100 * r.v) / max + "%",
              }}
            />
          </i>
          <code>
            {num(r.v)} {r.v == null ? "" : unit}
          </code>
        </div>
      ))}
    </figure>
  );
}

/** Utilization 0–100 %, one bar per component, marked at the 90 % saturation guide. */
export function UtilBars({
  rows,
  focus,
}: {
  rows: {
    id: string;
    label: string;
    value: number | null | undefined;
    note?: string;
  }[];
  focus?: (id: string) => void;
}) {
  return (
    <figure
      className="obs-chart"
      aria-label="Utilization by component, percent"
    >
      {rows.map((r) => {
        const v = r.value == null ? null : Math.max(0, Math.min(1, r.value));
        return (
          <button
            key={r.id}
            className={"obs-bar util" + (v != null && v >= 0.9 ? " hot" : "")}
            onClick={() => focus?.(r.id)}
            title={r.note}
          >
            <span>{r.label}</span>
            <i
              role="meter"
              aria-label={r.label + " utilization"}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={v == null ? undefined : Math.round(v * 100)}
            >
              <u style={{ width: v == null ? 0 : v * 100 + "%" }} />
              <s />
            </i>
            <code>{v == null ? dash : num(v * 100, 3) + " %"}</code>
          </button>
        );
      })}
    </figure>
  );
}

/** One stacked bar splitting a total into labelled, mutually exclusive outcomes. */
export function Outcomes({
  parts,
  total,
}: {
  parts: { k: string; v: number; tone: "ok" | "bad" | "warn" | "info" }[];
  total: number;
}) {
  const sum = parts.reduce((s, p) => s + p.v, 0);
  return (
    <figure className="obs-chart" aria-label="Outcome split">
      <div className="obs-stack" aria-hidden="true">
        {parts.map((p) =>
          p.v > 0 && total > 0 ? (
            <u
              key={p.k}
              className={p.tone}
              style={{ width: (100 * p.v) / total + "%" }}
            />
          ) : null,
        )}
      </div>
      <ul className="obs-legend">
        {parts.map((p) => (
          <li key={p.k}>
            <i className={p.tone} />
            {p.k}
            <code>
              {num(p.v)}
              {total > 0 && " · " + num((100 * p.v) / total, 3) + " %"}
            </code>
          </li>
        ))}
        {sum < total && (
          <li>
            <i />
            unresolved
            <code>{num(total - sum)}</code>
          </li>
        )}
      </ul>
    </figure>
  );
}

export type Mark = { row: string; at: number; label: string };

/**
 * Event timeline for one request: one row per component, one marker per recorded event at its
 * recorded virtual time. This is a timeline of events, not of spans: durations are not inferred.
 */
export function Timeline({
  marks,
  pick,
}: {
  marks: Mark[];
  pick?: (row: string) => void;
}) {
  if (!marks.length) return null;
  const rows = [...new Set(marks.map((m) => m.row))];
  const lo = Math.min(...marks.map((m) => m.at)),
    hi = Math.max(...marks.map((m) => m.at)),
    span = hi - lo || 1;
  return (
    <figure
      className="obs-chart obs-timeline"
      aria-label="Event timeline, virtual ms"
    >
      {rows.map((r) => (
        <button key={r} className="obs-bar" onClick={() => pick?.(r)}>
          <span>{r}</span>
          <i>
            {marks
              .filter((m) => m.row === r)
              .map((m, k) => (
                <b
                  key={k}
                  title={m.label + " @ " + num(m.at, 6) + " ms"}
                  style={{ left: (100 * (m.at - lo)) / span + "%" }}
                />
              ))}
          </i>
        </button>
      ))}
      <div className="obs-axis">
        <code>{num(lo, 6)} ms</code>
        <code>{num(hi, 6)} ms</code>
      </div>
    </figure>
  );
}
