"use client";

import { useSyncExternalStore } from "react";

const query = () => matchMedia("(max-width: 63.99rem)");
const watch = (changed: () => void) => { const list = query(); list.addEventListener("change", changed); return () => list.removeEventListener("change", changed); };
/** Phones and small tablets: the layout with tabs at the bottom. The same width as the "lg" classes. */
export const usePhone = () => useSyncExternalStore(watch, () => query().matches, () => false);

const TABS = ["/", "/customers", "/pos", "/products"];
export const isTab = (path: string) => TABS.includes(path);

/** Where the back button goes when the app was opened on this very page. */
export function parentOf(path: string): string {
  const up = path.split("/").slice(0, -1).join("/");
  return up || "/";
}

/** The pages passed through since the app was opened. Coming back to the one before takes the last one off. */
export type Move = "in" | "out" | "none";
export function step(trail: string[], path: string): { trail: string[]; move: Move } {
  if (trail.at(-1) === path) return { trail, move: "none" };
  if (trail.at(-2) === path) return { trail: trail.slice(0, -1), move: "out" };
  // A tab is a fresh start and has nothing to slide in from.
  return { trail: [...trail, path].slice(-50), move: trail.length === 0 || isTab(path) ? "none" : "in" };
}
