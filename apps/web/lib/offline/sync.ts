import { api, ApiError, isUnreachable, type Me, type Page, type Party, type Product, type Sale } from "../api";
import { loadSnapshot, putQueued, queuedSales, removeQueued, saveSnapshot, snapshotKey, type Place, type QueuedSale, type Seller } from "./store";

/** Protocol: apps/docs/offline-sync.md. */
const KEEP_SENT = 24 * 3600_000;
const REFRESH_AFTER = 30 * 60_000;

const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("dokanos-queue");
const watchers = new Set<() => void>();
export function announceQueue() {
  watchers.forEach((watcher) => watcher());
  channel?.postMessage("changed");
}
if (channel) channel.onmessage = () => watchers.forEach((watcher) => watcher());
export const watchQueue = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };

export async function enqueue(sale: QueuedSale) {
  await putQueued(sale);
  // Asks the browser not to clear this site's storage when space runs low.
  void navigator.storage?.persist?.().catch(() => false);
  announceQueue();
}

export type Verdict = "synced" | "failed" | "wait";
/** Only a clear answer about the sale itself may take it out of the queue. */
export function judge(error: unknown): Verdict {
  if (!error) return "synced";
  if (!(error instanceof ApiError) || isUnreachable(error)) return "wait";
  if (error.status >= 500 || [401, 408, 419, 429].includes(error.status) || error.code === "password_change_required") return "wait";
  return "failed";
}

/** Sends waiting sales one by one, oldest first. Safe to call at any time and from several tabs. */
export async function syncQueue(userId: string): Promise<number> {
  const run = async () => {
    const queue = await queuedSales();
    const old = queue.filter((sale) => sale.state === "synced" && Date.now() - Date.parse(sale.soldAt) > KEEP_SENT);
    for (const sale of old) await removeQueued(sale.id);
    const waiting = queue.filter((sale) => sale.state === "pending" && sale.userId === userId);
    if (!waiting.length) return 0;

    // Another tab may have signed in as someone else. Their name must not go on these sales.
    const me = await api<{ data: Me }>("GET", "auth/me", undefined, { timeout: 10_000 }).catch(() => null);
    if (me?.data.id !== userId) return 0;
    let sent = 0;
    for (const sale of waiting) {
      try {
        const { data } = await api<{ data: Sale }>("POST", "sales", sale.body, { shop: sale.shopId, branch: sale.branchId });
        await putQueued({ ...sale, state: "synced", error: undefined, serverId: data.id, view: { ...sale.view, number: data.number } });
        sent++;
      } catch (error) {
        if (judge(error) === "wait") break;
        const { code, message, details } = error as ApiError;
        await putQueued({ ...sale, state: "failed", error: { code, message, details } });
      }
      announceQueue();
    }
    return sent;
  };
  if (!navigator.locks) return run();
  return navigator.locks.request("dokanos-sync", { ifAvailable: true }, (lock) => (lock ? run() : 0));
}

async function allPages<T>(path: string, perPage: number, options: { shop: string; branch?: string }): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const { data, meta } = await api<Page<T>>("GET", `${path}${path.includes("?") ? "&" : "?"}per_page=${perPage}&page=${page}`, undefined, options);
    rows.push(...data);
    if (page >= meta.pages) return rows;
  }
}

/** Copies what the till needs. Skipped while the copy is fresh, to spare mobile data. */
export async function refreshSnapshot(place: Place, mayPickCustomers: boolean, force = false) {
  const old = await loadSnapshot(place);
  if (!force && old && Date.now() - old.at < REFRESH_AFTER) return;
  const at = Date.now();
  const from = { shop: place.shopId, branch: place.branchId };
  const [products, customers, categories, shop, sellers] = await Promise.all([
    allPages<Product>("products?sort=popular", 500, from),
    mayPickCustomers ? allPages<Party>("customers", 200, from) : [],
    api<{ data: { id: string; name: string }[] }>("GET", "categories", undefined, from),
    api<{ data: { letterhead: Sale["shop"] } }>("GET", "shop", undefined, from),
    api<{ data: Seller[] }>("GET", "sellers", undefined, from),
  ]);
  // Buying prices are not needed at the till, so they do not stay on the device.
  for (const product of products) { delete product.stock_value; delete product.average_cost; }
  await saveSnapshot({ key: snapshotKey(place), at, products, customers, categories: categories.data, shop: shop.data.letterhead, sellers: sellers.data });
}
