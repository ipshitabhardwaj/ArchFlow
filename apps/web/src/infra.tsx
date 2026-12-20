import type { ReactNode } from "react";

/** Infrastructure kinds, as the distributed graph contract defines them. */
export type InfraKind =
  | "source"
  | "app"
  | "balance"
  | "cache"
  | "sql"
  | "replicas"
  | "queue"
  | "worker"
  | "external"
  | "bucket"
  | "breaker"
  | "fan";

/** Component library grouping. Order is the order shown. */
export const CATEGORIES: { id: string; label: string; kinds: InfraKind[] }[] = [
  { id: "traffic", label: "Traffic", kinds: ["source", "balance", "bucket"] },
  { id: "compute", label: "Compute", kinds: ["app", "worker", "fan"] },
  { id: "data", label: "Data", kinds: ["cache", "sql", "replicas"] },
  { id: "messaging", label: "Messaging", kinds: ["queue"] },
  {
    id: "resilience",
    label: "Resilience and external",
    kinds: ["breaker", "external"],
  },
];

const PATHS: Record<InfraKind, ReactNode> = {
  source: (
    <>
      <circle cx="4.5" cy="10" r="1.7" fill="currentColor" />
      <path d="M8.2 6.6a5 5 0 0 1 0 6.8M11.2 4.2a8.6 8.6 0 0 1 0 11.6" />
    </>
  ),
  balance: (
    <>
      <path d="M2.5 10h4.2M6.7 10L12 4.6h5M6.7 10h10.3M6.7 10L12 15.4h5" />
      <circle cx="17.2" cy="4.6" r="1.1" fill="currentColor" />
      <circle cx="17.2" cy="10" r="1.1" fill="currentColor" />
      <circle cx="17.2" cy="15.4" r="1.1" fill="currentColor" />
    </>
  ),
  app: (
    <>
      <rect x="2.5" y="5.5" width="11" height="9" rx="2" />
      <path d="M6 3h9a2.5 2.5 0 0 1 2.5 2.5V13" />
      <path d="M5.6 10h4.8" />
    </>
  ),
  fan: (
    <path d="M2.5 10h3.2M5.7 10c2.2 0 2.2-5 5-5M5.7 10c2.2 0 2.2 5 5 5M10.7 5h1.4M10.7 15h1.4M12.1 5c2.2 0 2.2 5 5.4 5M12.1 15c2.2 0 2.2-5 5.4-5" />
  ),
  cache: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="2.5" />
      <path d="M10.8 6.5L7.8 10.4h3.4L9.2 13.6" />
    </>
  ),
  sql: (
    <>
      <ellipse cx="10" cy="5.2" rx="6" ry="2.4" />
      <path d="M4 5.2v9.6c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4V5.2M4 10c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4" />
    </>
  ),
  replicas: (
    <>
      <ellipse cx="7.5" cy="5.6" rx="4.6" ry="2" />
      <path d="M2.9 5.6v7.2c0 1.1 2 2 4.6 2s4.6-.9 4.6-2V5.6M2.9 9.2c0 1.1 2 2 4.6 2s4.6-.9 4.6-2" />
      <path d="M14.6 8.4c1.6.2 2.9.9 2.9 1.8v5.6c0 1.1-2 2-4.6 2" />
    </>
  ),
  queue: (
    <>
      <rect x="2.5" y="6.5" width="15" height="7" rx="3.5" />
      <path d="M7 6.5v7M11 6.5v7M14.4 10h.01" />
    </>
  ),
  worker: (
    <>
      <path d="M10 2.8l6 3.4v7.6l-6 3.4-6-3.4V6.2z" />
      <circle cx="10" cy="10" r="2.3" />
    </>
  ),
  bucket: <path d="M3 4h14l-5.2 6.2v5.3L8.2 17v-6.8z" />,
  breaker: (
    <>
      <path d="M2.5 10h4.2M13.3 10h4.2" />
      <circle cx="7.6" cy="10" r="1.2" />
      <circle cx="12.4" cy="10" r="1.2" />
      <path d="M8 6.4l4.6-1.4" />
    </>
  ),
  external: (
    <path d="M6 15.5h8.2a3.3 3.3 0 0 0 .6-6.5 4.8 4.8 0 0 0-9.2.9A3.2 3.2 0 0 0 6 15.5z" />
  ),
};

/** One glyph per kind. Drawn, not lettered: the shape says what the component does. */
export function Glyph({ kind, size = 18 }: { kind: InfraKind; size?: number }) {
  return (
    <svg
      className="glyph"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[kind]}
    </svg>
  );
}

/** Segmented meter: `value` in [0, 1] of the measured quantity. Never drawn without a measurement. */
export function Meter({
  value,
  n = 16,
  tone = "",
  label,
}: {
  value: number;
  n?: number;
  tone?: "hot" | "";
  label: string;
}) {
  const v = Math.max(0, Math.min(1, value));
  const on = Math.round(v * n);
  return (
    <span
      className={"meter " + tone}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
    >
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < on || (i === 0 && v > 0) ? "on" : ""} />
      ))}
    </span>
  );
}

/** One pip per slot (capped), filled for slots busy at the moment of the snapshot. */
export function Pips({ total, busy }: { total: number; busy: number }) {
  const shown = Math.min(total, 12);
  return (
    <span className="pips" aria-label={`${busy} of ${total} slots busy`}>
      {Array.from({ length: shown }, (_, i) => (
        <i key={i} className={i < busy ? "on" : ""} />
      ))}
      {total > shown && <em>+{total - shown}</em>}
    </span>
  );
}

/** Proportional split of measured per-route counts (a balancer's actual routing). */
export function Split({ routes }: { routes: Record<string, number> }) {
  const e = Object.entries(routes).filter(([, v]) => v > 0);
  const total = e.reduce((a, [, v]) => a + v, 0);
  if (!total) return null;
  return (
    <span
      className="split-bar"
      role="img"
      aria-label={e.map(([k, v]) => `${k} ${v}`).join(", ")}
    >
      {e.map(([k, v], i) => (
        <i
          key={k}
          className={"s" + (i % 4)}
          style={{ flexGrow: v }}
          title={`${k}: ${v}`}
        />
      ))}
    </span>
  );
}
