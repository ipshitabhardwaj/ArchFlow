import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

/**
 * The one workspace layout shared by every studio. Layout is a CSS grid with
 * explicit tracks: header / toolbar / body / dock / status bar. The body is
 * explorer | splitter | stage | splitter | inspector. Sizes are persisted per
 * workspace id; panels can be collapsed (props) and resized by pointer or keyboard.
 */
type Sizes = { l: number; r: number; d: number; dockOpen: boolean };
const DEFAULTS: Sizes = { l: 212, r: 288, d: 250, dockOpen: true };
const LIMITS = {
  l: [168, 380],
  r: [248, 520],
  d: [112, 720],
} as const;
const clamp = (v: number, [lo, hi]: readonly [number, number]) =>
  Math.max(lo, Math.min(hi, v));

function load(id: string): Sizes {
  try {
    const raw: unknown = JSON.parse(
      localStorage.getItem("archflow.ws." + id) ?? "null",
    );
    if (raw && typeof raw === "object") {
      const o = raw as Partial<Sizes>;
      return {
        l: clamp(Number(o.l ?? DEFAULTS.l), LIMITS.l),
        r: clamp(Number(o.r ?? DEFAULTS.r), LIMITS.r),
        d: clamp(Number(o.d ?? DEFAULTS.d), LIMITS.d),
        dockOpen: o.dockOpen !== false,
      };
    }
  } catch {
    /* storage unavailable or malformed: use defaults */
  }
  return DEFAULTS;
}

function Splitter({
  axis,
  value,
  range,
  label,
  onChange,
  invert,
}: {
  axis: "x" | "y";
  value: number;
  range: readonly [number, number];
  label: string;
  onChange: (v: number) => void;
  invert?: boolean;
}) {
  const start = useRef<{ at: number; from: number } | null>(null);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { at: axis === "x" ? e.clientX : e.clientY, from: value };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = start.current;
    if (!s) return;
    const d = (axis === "x" ? e.clientX : e.clientY) - s.at;
    onChange(clamp(s.from + (invert ? -d : d), range));
  };
  const key = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 12;
    const dir =
      axis === "x"
        ? e.key === "ArrowRight"
          ? 1
          : e.key === "ArrowLeft"
            ? -1
            : 0
        : e.key === "ArrowDown"
          ? 1
          : e.key === "ArrowUp"
            ? -1
            : 0;
    if (!dir) return;
    e.preventDefault();
    onChange(clamp(value + (invert ? -dir : dir) * step, range));
  };
  return (
    <div
      className={"splitter " + axis}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuemin={range[0]}
      aria-valuemax={range[1]}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
      onKeyDown={key}
      onDoubleClick={() =>
        onChange(axis === "x" ? (invert ? DEFAULTS.r : DEFAULTS.l) : DEFAULTS.d)
      }
    />
  );
}

export function Workspace({
  id,
  className = "",
  header,
  toolbar,
  alerts,
  explorer,
  inspector,
  dock,
  status,
  dockHeight,
  onDockHeight,
  explorerOpen = true,
  inspectorOpen = true,
  children,
}: {
  id: string;
  className?: string;
  header: ReactNode;
  toolbar?: ReactNode;
  alerts?: ReactNode;
  explorer?: ReactNode;
  inspector?: ReactNode;
  dock?: ReactNode;
  status?: ReactNode;
  /** Controlled results-dock height in px (0 = collapsed). Omit for the persisted, built-in dock chrome. */
  dockHeight?: number;
  onDockHeight?: (n: number) => void;
  explorerOpen?: boolean;
  inspectorOpen?: boolean;
  children: ReactNode;
}) {
  const [s, setS] = useState(() => load(id));
  useEffect(() => {
    try {
      localStorage.setItem("archflow.ws." + id, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  }, [id, s]);
  const set = useCallback(
    (p: Partial<Sizes>) => setS((v) => ({ ...v, ...p })),
    [],
  );
  const showL = explorerOpen && explorer != null,
    showR = inspectorOpen && inspector != null;
  const style = {
    "--ws-l": (showL ? s.l : 0) + "px",
    "--ws-r": (showR ? s.r : 0) + "px",
    "--ws-d": s.d + "px",
  } as CSSProperties;
  return (
    <main className={"ws " + className} style={style}>
      <header className="top row">{header}</header>
      {toolbar && <div className="commands row">{toolbar}</div>}
      <div className="ws-body">
        {showL ? (
          <>
            <aside className="ws-explorer" aria-label="Component explorer">
              {explorer}
            </aside>
            <Splitter
              axis="x"
              value={s.l}
              range={LIMITS.l}
              label="Resize explorer"
              onChange={(l) => set({ l })}
            />
          </>
        ) : (
          <>
            <span />
            <span />
          </>
        )}
        <div className="ws-stage">
          {alerts}
          {children}
        </div>
        {showR ? (
          <>
            <Splitter
              axis="x"
              invert
              value={s.r}
              range={LIMITS.r}
              label="Resize inspector"
              onChange={(r) => set({ r })}
            />
            <aside className="ws-inspector" aria-label="Inspector">
              {inspector}
            </aside>
          </>
        ) : (
          <>
            <span />
            <span />
          </>
        )}
      </div>
      {dock != null && dockHeight !== undefined && (
        <section className="ws-dock" aria-label="Observability">
          {dockHeight > 0 && (
            <Splitter
              axis="y"
              invert
              value={dockHeight}
              range={LIMITS.d}
              label="Resize observability panel"
              onChange={(d) => onDockHeight?.(d)}
            />
          )}
          <div
            className="ws-dockbody"
            style={dockHeight > 0 ? { height: dockHeight + 44 } : undefined}
          >
            {dock}
          </div>
        </section>
      )}
      {dock != null && dockHeight === undefined && (
        <section
          className={"ws-dock" + (s.dockOpen ? "" : " closed")}
          aria-label="Observability"
        >
          {s.dockOpen && (
            <Splitter
              axis="y"
              invert
              value={s.d}
              range={LIMITS.d}
              label="Resize observability panel"
              onChange={(d) => set({ d })}
            />
          )}
          <div className="ws-dockbar row">
            <button
              aria-expanded={s.dockOpen}
              onClick={() => set({ dockOpen: !s.dockOpen })}
            >
              {s.dockOpen ? "Hide results" : "Show results"}
            </button>
          </div>
          {s.dockOpen && <div className="ws-dockbody">{dock}</div>}
        </section>
      )}
      {status && (
        <footer className="statusbar row" aria-label="Status">
          {status}
        </footer>
      )}
    </main>
  );
}
