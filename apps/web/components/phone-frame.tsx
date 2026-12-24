"use client";

import { ChevronLeft } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { parentOf, step } from "@/lib/phone-page";

/** The place in the top bar where a page below a tab shows its name on a phone. Null means the page shows it itself. */
export const TitleSlot = createContext<HTMLElement | null>(null);
export const useTitleSlot = () => useContext(TitleSlot);

let trail: string[] = [];
let tappedBack = false;

export function BackButton() {
  const { t } = useI18n();
  const router = useRouter();
  const path = usePathname();
  const back = () => {
    tappedBack = true;
    if (trail.length > 1) router.back(); else router.replace(parentOf(path));
  };
  return (
    <button type="button" aria-label={t("common.back")} onClick={back} className="-ml-3 grid size-11 shrink-0 place-items-center rounded-md text-ink">
      <ChevronLeft size={26} strokeWidth={2} aria-hidden />
    </button>
  );
}

/** Slides a page in from the right and the earlier one back from the left. Phones only. */
export function PageSlide({ children }: { children: ReactNode }) {
  const path = usePathname();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const next = step(trail, path);
    trail = next.trail;
    // A swipe back already moves the page on an iPhone, so only our own button slides it.
    const from = next.move === "in" ? "28%" : tappedBack ? "-18%" : null;
    tappedBack = false;
    if (!from || matchMedia("(prefers-reduced-motion: reduce), (min-width: 64rem)").matches) return;
    box.current?.animate([{ transform: `translateX(${from})`, opacity: 0.3 }, { transform: "none", opacity: 1 }], { duration: 200, easing: "cubic-bezier(.2,.8,.3,1)" });
  }, [path]);
  // A page that is sliding in must not make the screen wider.
  return <div className="max-lg:overflow-x-clip"><div ref={box}>{children}</div></div>;
}

/**
 * Tells the styles how much of the screen the keyboard covers. Android makes the page shorter by itself; an iPhone lays
 * the keyboard over it. The tabs step aside in both cases, and a form keeps its save button above the keys.
 */
export function useKeyboard() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view || !matchMedia("(pointer: coarse)").matches) return;
    const root = document.documentElement;
    let tallest = 0;
    let width = 0;
    const measure = () => {
      if (view.width !== width && view.scale === 1) { width = view.width; tallest = 0; }
      tallest = Math.max(tallest, view.height);
      const typing = document.activeElement?.matches("input:not([type=radio]):not([type=checkbox]):not([type=file]), textarea, select") ?? false;
      const open = typing && view.scale === 1 && view.height < tallest * 0.78;
      root.toggleAttribute("data-keyboard", open);
      root.style.setProperty("--keyboard", `${open ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0}px`);
    };
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    document.addEventListener("focusout", measure);
    // Without a listener, an iPhone does not show that something is being pressed.
    const press = () => {};
    document.addEventListener("touchstart", press, { passive: true });
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
      document.removeEventListener("focusout", measure);
      document.removeEventListener("touchstart", press);
    };
  }, []);
}
