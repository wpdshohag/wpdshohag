import type { Me, Page, Party, Product, Sale } from "@web/api";
import { applyQueue, findLocalCustomers, findLocalProducts, judge } from "@web/offline/local";
import { api, failedJustNow, isUnreachable, type ApiError } from "./api";
import { loadSnapshot, putQueued, queuedSales, removeQueued, saveSnapshot, snapshotKey, type Place, type QueuedSale, type Seller } from "./store";

/** Protocol: apps/docs/offline-sync.md. */
const KEEP_SENT = 24 * 3600_000;
const REFRESH_AFTER = 30 * 60_000;
const LIST_TIMEOUT = 8_000;

const watchers = new Set<() => void>();
export const watchQueue = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };
export const announceQueue = () => watchers.forEach((watcher) => watcher());

export async function enqueue(sale: QueuedSale) {
  await putQueued(sale);
  announceQueue();
}

let running: Promise<number> | null = null;
/** Sends waiting sales one by one, oldest first. A second call while one is running waits for the same work. */
export function syncQueue(userId: string): Promise<number> {
  return (running ??= send(userId).finally(() => { running = null; }));
}

async function send(userId: string): Promise<number> {
  const queue = await queuedSales();
  for (const sale of queue) if (sale.state === "synced" && Date.now() - Date.parse(sale.soldAt) > KEEP_SENT) await removeQueued(sale.id);
  const waiting = queue.filter((sale) => sale.state === "pending" && sale.userId === userId);
  if (!waiting.length) return 0;

  // Nobody's sales may go out under another name.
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
  }
  announceQueue();
  return sent;
}

async function allPages<T>(path: string, perPage: number, place: { shop: string; branch?: string }): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const { data, meta } = await api<Page<T>>("GET", `${path}${path.includes("?") ? "&" : "?"}per_page=${perPage}&page=${page}`, undefined, place);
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
  // Buying prices are not needed at the till, so they do not stay on the phone.
  for (const product of products) { delete product.stock_value; delete product.average_cost; }
  await saveSnapshot({ key: snapshotKey(place), at, products, customers, categories: categories.data, shop: shop.data.letterhead, sellers: sellers.data });
}

/** Asks the server, and falls back to this phone's copy when it cannot be reached. */
async function withCopy<T>(ask: () => Promise<T>, local: () => Promise<T | null>): Promise<T> {
  if (failedJustNow()) {
    const copy = await local().catch(() => null);
    if (copy) return copy;
  }
  try {
    return await ask();
  } catch (error) {
    const copy = isUnreachable(error) ? await local().catch(() => null) : null;
    if (copy) return copy;
    throw error;
  }
}

export async function tillCopy(place: Place) {
  const [snapshot, queue] = await Promise.all([loadSnapshot(place), queuedSales()]);
  return snapshot ? applyQueue(snapshot, queue) : null;
}

export const ask = (values: Record<string, string>) => Object.entries(values).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
const page = <T,>(data: T[], total: number): Page<T> => ({ data, meta: { page: 1, pages: 1, total } });

export const tillProducts = (place: Place, search: string, category = "", limit = 60) => withCopy<Page<Product>>(
  () => api("GET", `products?${ask({ search, category_id: category, per_page: String(limit), sort: "popular" })}`, undefined, { timeout: LIST_TIMEOUT }),
  async () => { const copy = await tillCopy(place); return copy && page(findLocalProducts(copy.products, search, category, limit), copy.products.length); },
);
export const tillCustomers = (place: Place, search: string) => withCopy<Page<Party>>(
  () => api("GET", `customers?${ask({ search, per_page: "20" })}`, undefined, { timeout: LIST_TIMEOUT }),
  async () => { const copy = await tillCopy(place); return copy && page(findLocalCustomers(copy.customers, search), copy.customers.length); },
);
export const tillSellers = (place: Place) => withCopy<Seller[]>(
  () => api<{ data: Seller[] }>("GET", "sellers", undefined, { timeout: LIST_TIMEOUT }).then((r) => r.data),
  async () => (await tillCopy(place))?.sellers ?? [],
);
export const tillCategories = (place: Place) => withCopy<{ id: string; name: string }[]>(
  () => api<{ data: { id: string; name: string }[] }>("GET", "categories", undefined, { timeout: LIST_TIMEOUT }).then((r) => r.data),
  async () => (await tillCopy(place))?.categories ?? null,
);
