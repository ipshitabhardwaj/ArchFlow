import { useEffect, useState } from "react";

export type Theme = "dark" | "light";
const KEY = "archflow.theme";
const EVENT = "archflow-theme";

/** Stored choice, else the operating-system preference, else dark. Storage can throw (private mode): never fatal. */
export function initialTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "dark" || v === "light") return v;
  } catch {
    /* storage unavailable */
  }
  try {
    return matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}
export const currentTheme = (): Theme =>
  document.documentElement.dataset["theme"] === "light" ? "light" : "dark";
export function applyTheme(t: Theme, persist = true) {
  document.documentElement.dataset["theme"] = t;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", t === "dark" ? "#15171b" : "#f8f9fa");
  if (persist)
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* ignore */
    }
  window.dispatchEvent(new Event(EVENT));
}
export const toggleTheme = () =>
  applyTheme(currentTheme() === "dark" ? "light" : "dark");

const NAMES = [
  "bg",
  "canvas",
  "panel",
  "raised",
  "line",
  "border",
  "text",
  "muted",
  "dim",
  "accent",
  "ok",
  "warn",
  "bad",
  "info",
  "edge",
  "dot",
] as const;
export type Colors = Record<(typeof NAMES)[number], string>;
const read = (): Colors => {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    NAMES.map((n) => [n, cs.getPropertyValue("--" + n).trim()]),
  ) as Colors;
};
/** Resolved token colours for APIs that cannot take var() (React Flow props, canvas, SVG markers). Re-reads on theme change. */
export function useColors(): Colors & { theme: Theme } {
  const [state, set] = useState(() => ({ ...read(), theme: currentTheme() }));
  useEffect(() => {
    const f = () => set({ ...read(), theme: currentTheme() });
    window.addEventListener(EVENT, f);
    return () => window.removeEventListener(EVENT, f);
  }, []);
  return state;
}
export function useTheme(): [Theme, () => void] {
  const [t, set] = useState<Theme>(currentTheme);
  useEffect(() => {
    const f = () => set(currentTheme());
    window.addEventListener(EVENT, f);
    return () => window.removeEventListener(EVENT, f);
  }, []);
  return [t, toggleTheme];
}
