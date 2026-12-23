import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

/** The page itself holds the theme: a script in the layout sets it before the first paint. */
const watchers = new Set<() => void>();
const watch = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };
const read = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export function setTheme(theme: Theme) {
  if (theme === "dark") document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme;
  try { localStorage.setItem("dokanos.theme", theme); } catch { /* A private window forgets it, but it still changes now. */ }
  watchers.forEach((watcher) => watcher());
}

export const useTheme = () => useSyncExternalStore(watch, read, () => "light" as const);
