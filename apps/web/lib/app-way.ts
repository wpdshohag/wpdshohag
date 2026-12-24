import { useSyncExternalStore } from "react";

/** How this device gets the app. "none" is the installed app itself, which needs no offer. */
export type AppWay = "none" | "android" | "iphone" | "computer";

export function appWay(agent: string, touchPoints: number, installed: boolean): AppWay {
  if (installed) return "none";
  if (/android/i.test(agent)) return "android";
  // An iPad calls itself a Mac, but no Mac has a touch screen.
  return /iphone|ipad|ipod/i.test(agent) || (/macintosh/i.test(agent) && touchPoints > 1) ? "iphone" : "computer";
}

const never = () => () => {};
const here = () => appWay(navigator.userAgent, navigator.maxTouchPoints, matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
export const useAppWay = () => useSyncExternalStore(never, here, () => "android" as AppWay);

/** The QR code on a computer opens the front page with this at its end, which opens the offer on the phone. */
export const APP_LINK = "#app";
const watch = (changed: () => void) => { addEventListener("hashchange", changed); return () => removeEventListener("hashchange", changed); };
export const useAppLink = () => useSyncExternalStore(watch, () => location.hash === APP_LINK, () => false);
export function leaveAppLink() {
  if (location.hash !== APP_LINK) return;
  history.replaceState(history.state, "", location.pathname + location.search);
  dispatchEvent(new HashChangeEvent("hashchange"));
}
