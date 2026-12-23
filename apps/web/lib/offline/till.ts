import { api, failedJustNow, isUnreachable, type Page, type Party, type Product } from "../api";
import { applyQueue, findLocalCustomers, findLocalProducts } from "./local";
import { loadSnapshot, queuedSales, type Place, type Seller } from "./store";

const LIST_TIMEOUT = 8_000;

/** Asks the server, and falls back to this device's copy when it cannot be reached. */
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

const page = <T,>(data: T[], total: number): Page<T> => ({ data, meta: { page: 1, pages: 1, total } });

export const tillProducts = (place: Place, search: string, category = "", limit = 60) => withCopy<Page<Product>>(
  () => api("GET", `products?${new URLSearchParams({ search, category_id: category, per_page: String(limit), sort: "popular" })}`, undefined, { timeout: LIST_TIMEOUT }),
  async () => { const copy = await tillCopy(place); return copy && page(findLocalProducts(copy.products, search, category, limit), copy.products.length); },
);

export const tillCustomers = (place: Place, search: string) => withCopy<Page<Party>>(
  () => api("GET", `customers?${new URLSearchParams({ search, per_page: "20" })}`, undefined, { timeout: LIST_TIMEOUT }),
  async () => { const copy = await tillCopy(place); return copy && page(findLocalCustomers(copy.customers, search), copy.customers.length); },
);

/** Who can be chosen as the seller. */
export const tillSellers = (place: Place) => withCopy<Seller[]>(
  () => api<{ data: Seller[] }>("GET", "sellers", undefined, { timeout: LIST_TIMEOUT }).then((r) => r.data),
  async () => (await tillCopy(place))?.sellers ?? [],
);

export const tillCategories = (place: Place) => withCopy<{ id: string; name: string }[]>(
  () => api<{ data: { id: string; name: string }[] }>("GET", "categories", undefined, { timeout: LIST_TIMEOUT }).then((r) => r.data),
  async () => (await tillCopy(place))?.categories ?? null,
);
