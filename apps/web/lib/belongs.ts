import { useSyncExternalStore } from "react";
import { currentShop } from "./api";

const never = () => () => {};
/** A shop was open in this browser, or this is the installed app. Such a person wants the shop or the login, not the front page. */
const belongs = () => currentShop() !== null || matchMedia("(display-mode: standalone)").matches;
export const useBelongs = () => useSyncExternalStore(never, belongs, () => false);
