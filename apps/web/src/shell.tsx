import { Moon, Sun } from "lucide-react";
import { useTheme } from "./theme";

/** ArchFlow wordmark: a module with an input socket and an output plug, and the flow between them. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="brand" aria-label="ArchFlow">
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <rect
          x="2.5"
          y="4.5"
          width="11"
          height="15"
          rx="3.2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M2.5 12h2.6"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M13.5 12H19"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="19.6" cy="12" r="2.1" fill="var(--accent)" />
      </svg>
      {!compact && (
        <span className="wordmark">
          <b>arch</b>
          <span>flow</span>
        </span>
      )}
    </span>
  );
}

export type Place = "serial" | "distributed" | "lab" | "projects";
const PLACES: [Place, string, string][] = [
  ["serial", "Serial", "./"],
  ["distributed", "Distributed", "?distributed"],
  ["lab", "Experiments", "?lab"],
  ["projects", "Projects", "?collab"],
];

/** Primary navigation, the same on every screen. Disabled while a run is live so a run is never abandoned by accident. */
export function NavTabs({
  current,
  disabled = false,
  hide = [],
  lab = "",
}: {
  current: Place;
  disabled?: boolean;
  hide?: Place[];
  lab?: string;
}) {
  return (
    <nav className="navtabs" aria-label="Application">
      {PLACES.filter(([p]) => !hide.includes(p)).map(([p, label, href]) => (
        <button
          key={p}
          className="navtab"
          aria-current={p === current ? "page" : undefined}
          disabled={disabled && p !== current}
          onClick={() =>
            p !== current &&
            location.assign(p === "lab" && lab ? "?lab&source=" + lab : href)
          }
        >
          {label}
        </button>
      ))}
    </nav>
  );
}

export function ThemeButton() {
  const [theme, toggle] = useTheme();
  return (
    <button
      className="iconbtn"
      aria-label={
        theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
      }
      title={theme === "dark" ? "Light theme" : "Dark theme"}
      onClick={toggle}
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </button>
  );
}
