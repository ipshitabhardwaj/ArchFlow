import {
  useState,
  useEffect,
  useRef,
  type ReactNode,
  type ButtonHTMLAttributes,
} from "react";
import { UsersRound, Server, Database, ChevronDown, X } from "lucide-react";
import type { Kind } from "./editor";
import { Glyph } from "./infra";
export const icons = { client: UsersRound, app: Server, sql: Database };
const serialGlyph = { client: "source", app: "app", sql: "sql" } as const;
export function Tile({ kind }: { kind: Kind }) {
  return (
    <span className={"tile " + kind}>
      <Glyph kind={serialGlyph[kind]} size={19} />
    </span>
  );
}
export function Btn({
  tip,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tip: string }) {
  return (
    <button type="button" aria-label={tip} title={tip} {...props}>
      {children}
    </button>
  );
}
export function Pick({
  title,
  value,
  choices,
  onChange,
}: {
  title: string;
  value: string;
  choices: readonly (readonly [string, string])[];
  onChange: (s: string) => void;
}) {
  return (
    <span className="pick">
      <select
        aria-label={title}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {choices.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </span>
  );
}
export function Field({
  title,
  value,
  unit,
  min = 0,
  max = 1e8,
  decimal = false,
  onChange,
}: {
  title: string;
  value: string | number;
  unit?: string;
  min?: number;
  max?: number;
  decimal?: boolean;
  onChange: (v: string) => void;
}) {
  const [draft, set] = useState(String(value));
  useEffect(() => set(String(value)), [value]);
  const numeric = typeof value === "number";
  const ok = numeric
    ? draft !== "" &&
      Number(draft) >= min &&
      Number(draft) <= max &&
      (decimal || Number.isInteger(Number(draft)))
    : !!draft.trim();
  return (
    <label className="field">
      {title}
      <span className={"entry" + (!ok ? " bad" : "")}>
        <input
          aria-label={title}
          aria-invalid={!ok}
          type={numeric ? "number" : "text"}
          min={min}
          max={max}
          maxLength={numeric ? undefined : max}
          step={decimal ? "any" : 1}
          value={draft}
          title={numeric ? min + " – " + max : title}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              set(String(value));
              e.currentTarget.value = String(value);
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            const next = e.currentTarget.value.trim();
            if (ok && next && next !== String(value)) onChange(next);
            else set(String(value));
          }}
        />
        {unit && <small>{unit}</small>}
      </span>
      {!ok && (
        <small className="error" role="alert">
          {numeric
            ? "Enter " + (decimal ? "" : "an integer ") + min + "–" + max + "."
            : "Name required."}{" "}
          Invalid changes revert on blur.
        </small>
      )}
    </label>
  );
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <div className="row split">
          <h2>{title}</h2>
          <Btn tip="Close" onClick={close}>
            <X />
          </Btn>
        </div>
        {children}
      </div>
    </dialog>
  );
}
