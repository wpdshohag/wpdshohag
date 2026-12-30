import Constants from "expo-constants";
import { ApiError } from "@web/errors";
import { preference, prefer, readToken, writeToken } from "./disk";

export { ApiError, isUnreachable } from "@web/errors";

const { server, build, play } = Constants.expoConfig!.extra as { server: string; build: number; play?: boolean };
const version = Constants.expoConfig?.version ?? "";
export { build, play, server, version };

let token = readToken();
let ended = false;
const tokenWatchers = new Set<() => void>();
export const hasToken = () => token !== null;
/** The screens follow the token itself, so no order of answers can leave someone on the wrong side of the door. */
export const watchToken = (watcher: () => void) => { tokenWatchers.add(watcher); return () => { tokenWatchers.delete(watcher); }; };
/** True after the server refused a token this phone had, for example because the password was changed elsewhere. */
export const wasSignedOut = () => ended;
export function setToken(next: string | null, refused = false) {
  token = next;
  ended = refused;
  writeToken(next);
  tokenWatchers.forEach((watcher) => watcher());
}

export const currentShop = () => preference("shop");
export const rememberShop = (id: string | null) => prefer("shop", id);
/** Each shop remembers which of its branches is open on this phone. */
export const currentBranch = (shop: string | null) => (shop ? preference(`branch.${shop}`) : null);
export const rememberBranch = (shop: string, id: string | null) => prefer(`branch.${shop}`, id);

type Connection = { online: boolean; since: number };
let connection: Connection = { online: true, since: 0 };
const watchers = new Set<() => void>();
export const getConnection = () => connection;
export const watchConnection = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };
function report(online: boolean) {
  if (connection.online && online) return;
  const changed = connection.online !== online;
  connection = { online, since: Date.now() };
  if (changed) watchers.forEach((watcher) => watcher());
}
/** Right after a failure nobody should wait for another timeout. */
export const failedJustNow = () => !connection.online && Date.now() - connection.since < 15_000;

/** Without a shop the open shop and branch are meant. With a shop, a branch left out is the main one. */
type Options = { shop?: string; branch?: string | null; timeout?: number };

export async function api<T>(method: string, path: string, body?: unknown, options: Options = {}): Promise<T> {
  const shop = options.shop ?? currentShop();
  const branch = options.shop ? options.branch : currentBranch(shop);
  const sent = token;
  const headers: Record<string, string> = {
    Accept: "application/json", ...(sent && { Authorization: `Bearer ${sent}` }), ...(shop && { "X-Shop-Id": shop }), ...(shop && branch && { "X-Branch-Id": branch }),
    ...(body !== undefined && { "Content-Type": "application/json" }),
  };

  let response: Response;
  let text: string;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), options.timeout ?? 30_000);
  try {
    response = await fetch(`${server}/api/v1/${path}`, { method, headers, signal: stop.signal, credentials: "omit", body: body === undefined ? undefined : JSON.stringify(body) });
    text = await response.text();
  } catch {
    report(false);
    throw new ApiError(0, "offline", "Network unavailable");
  } finally {
    clearTimeout(timer);
  }
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = undefined; }
  // A gateway answers these when the application itself could not be reached. A page instead of data comes from the sign-in of a Wi-Fi network.
  if ([502, 503, 504].includes(response.status) || (response.ok && json === undefined)) {
    report(false);
    throw new ApiError(response.status, "offline", "Server unavailable");
  }
  report(true);

  if (!response.ok) {
    if (response.status === 401 && sent && sent === token) setToken(null, true);
    const code = json?.code ?? (json?.errors ? "validation" : response.status === 401 ? "signed_out" : response.status === 404 ? "not_found" : "server");
    throw new ApiError(response.status, code, json?.message ?? "", json?.errors, json?.details);
  }
  return json as T;
}
