"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/providers";
import { currentShop } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { mayLeave, newAddress } from "@/lib/moved";
import { settle, untouched, touch } from "@/lib/touched";

const CHECK_EVERY = 15 * 60_000;
const CHECK_GAP = 60_000;
const QUIET = 5_000;
const JUST_UPDATED = "dokanos.updated";

/**
 * Keeps the app itself on the device, and moves an open page to a new version, or to the new address of the site, without anyone
 * doing anything.
 * It reloads only between pages, or on a page where nothing was tapped or typed, so a bill or a form is never lost.
 */
export function KeepCurrent() {
  const client = useQueryClient();
  const pathname = usePathname();
  const toast = useToast();
  const { t } = useI18n();
  const waiting = useRef(false);
  const from = useRef(pathname);

  // Leaving a page is a safe moment, unless something is still being saved.
  useEffect(() => {
    if (from.current === pathname) return;
    from.current = pathname;
    settle();
    if (waiting.current && client.isMutating() === 0) reload();
  }, [pathname, client]);

  useEffect(() => {
    try {
      if (!sessionStorage.getItem(JUST_UPDATED)) return;
      sessionStorage.removeItem(JUST_UPDATED);
    } catch { return; }
    toast(t("app.updated"));
  }, [toast, t]);

  // The old address. The page leaves once nothing is being done on it and every sale kept here has reached the server.
  useEffect(() => {
    if (!newAddress(location, false)) return;
    let gone = false;
    const leave = async () => {
      if (gone || !untouched() || document.querySelector("dialog[open]") || client.isMutating() > 0) return;
      // Without internet the new address cannot open, and this one still can.
      const reachable = await fetch("/up", { cache: "no-store", signal: AbortSignal.timeout(8_000) }).then((r) => r.ok).catch(() => false);
      if (!reachable || gone || !(await mayLeave().catch(() => false)) || !untouched()) return;
      gone = true;
      // The panel has a sign-in of its own.
      location.replace(newAddress(location, currentShop() !== null && !location.pathname.startsWith("/admin"))!);
    };
    void leave();
    const trying = setInterval(() => void leave(), 10_000);
    return () => { gone = true; clearInterval(trying); };
  }, [client, pathname]);

  useEffect(() => {
    const workers = navigator.serviceWorker;
    // Development has no service worker.
    if (process.env.NODE_ENV !== "production" || !workers) return;

    let registration: ServiceWorkerRegistration | undefined;
    let checked = Date.now();
    let active = Date.now();
    const check = () => { checked = Date.now(); void registration?.update().catch(() => {}); };
    const move = (quiet: number) => {
      if (waiting.current && Date.now() - active >= quiet && untouched() && !document.querySelector("dialog[open]") && client.isMutating() === 0) reload();
    };

    const arrived = ({ data }: MessageEvent) => {
      const own = document.documentElement.dataset.version;
      if (own && typeof data?.version === "string" && data.version !== own) waiting.current = true;
    };
    const seen = () => {
      move(0);
      if (document.visibilityState === "visible" && Date.now() - checked > CHECK_GAP) check();
    };
    const acted = () => { active = Date.now(); touch(); };
    const moved = () => { active = Date.now(); };

    workers.addEventListener("message", arrived);
    workers.startMessages();
    void workers.register("/sw.js", { updateViaCache: "none" }).then((r) => { registration = r; }).catch(() => {});
    const checking = setInterval(check, CHECK_EVERY);
    const moving = setInterval(() => move(QUIET), 1_000);
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("online", check);
    // Heard before the page's own handlers, which may say that the work is finished.
    for (const name of ["pointerdown", "keydown", "input"]) window.addEventListener(name, acted, true);
    for (const name of ["pointermove", "wheel"]) window.addEventListener(name, moved, { capture: true, passive: true });
    return () => {
      workers.removeEventListener("message", arrived);
      clearInterval(checking);
      clearInterval(moving);
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("online", check);
      for (const name of ["pointerdown", "keydown", "input"]) window.removeEventListener(name, acted, true);
      for (const name of ["pointermove", "wheel"]) window.removeEventListener(name, moved, true);
    };
  }, [client]);

  return null;
}

function reload() {
  try { sessionStorage.setItem(JUST_UPDATED, "1"); } catch { /* Only the short message is lost. */ }
  location.reload();
}
