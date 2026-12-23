import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Me, Party, Product, Sale } from "../api";

/** The body of POST /sales. It is stored and sent again exactly as it was first tried. */
export type SaleBody = {
  client_id: string; quote_id?: string; seller_id?: string | null; customer_id: string | null; new_customer?: { name: string; phone: string }; due_date?: string | null; invoice_discount: string;
  items: { variant_id: string | null; name?: string; quantity: string; unit_price: string; serials?: string[] }[];
  instalments?: { due_on: string; amount: string }[];
  payments: { method: string; amount: string; reference?: string | null }[];
  offline?: true; sold_at?: string;
};
export type QueuedSale = {
  id: string; userId: string; shopId: string; branchId?: string; soldAt: string; body: SaleBody; view: Sale;
  state: "pending" | "failed" | "synced"; error?: { code: string; message: string; details: Record<string, string> }; serverId?: string;
};
/** Someone who earns a share of their sales. */
export type Seller = { id: string; name: string; me: boolean };
export type Snapshot = {
  key: string; at: number; shop: Sale["shop"]; products: Product[]; customers: Party[]; categories: { id: string; name: string }[];
  /** Copies made before commissions existed have none. */
  sellers?: Seller[];
};

interface Schema extends DBSchema {
  me: { key: string; value: Me };
  snapshots: { key: string; value: Snapshot };
  queue: { key: string; value: QueuedSale };
}

let opened: Promise<IDBPDatabase<Schema>> | null = null;
const db = () => (opened ??= openDB<Schema>("dokanos", 1, {
  upgrade(database) {
    database.createObjectStore("me");
    database.createObjectStore("snapshots", { keyPath: "key" });
    database.createObjectStore("queue", { keyPath: "id" });
  },
  terminated: () => { opened = null; },
}).catch((error) => { opened = null; throw error; }));

/** Stock and receipts belong to a branch, so each branch of a shop has its own copy. */
export type Place = { userId: string; shopId: string; branchId?: string };
export const snapshotKey = ({ userId, shopId, branchId }: Place) => [userId, shopId, branchId].filter(Boolean).join(":");

/** Keeps who is signed in, so the till opens without internet. Another person's copied lists are wiped. */
export async function rememberMe(me: Me) {
  const store = await db();
  const before = await store.get("me", "me");
  if (before && before.id !== me.id) await store.clear("snapshots");
  // So are the lists of a shop this person left, or of books that were closed.
  const shops = new Set(me.shops.map((shop) => shop.id));
  for (const key of await store.getAllKeys("snapshots")) if (!shops.has(key.split(":")[1])) await store.delete("snapshots", key);
  await store.put("me", me, "me");
}
export const recallMe = async () => (await db()).get("me", "me");
export const saveSnapshot = async (snapshot: Snapshot) => { await (await db()).put("snapshots", snapshot); };
export const loadSnapshot = async (place: Place) => (await db()).get("snapshots", snapshotKey(place));

export const queuedSales = async () => (await (await db()).getAll("queue")).sort((a, b) => a.soldAt.localeCompare(b.soldAt));
export const queuedSale = async (id: string) => (await db()).get("queue", id);
export const putQueued = async (sale: QueuedSale) => { await (await db()).put("queue", sale); };
export const removeQueued = async (id: string) => { await (await db()).delete("queue", id); };

/** On logout everything copied from the server goes. Unsent sales are never removed here. */
export async function forgetDevice() {
  const store = await db();
  await store.clear("me");
  await store.clear("snapshots");
  for (const sale of await store.getAll("queue")) if (sale.state === "synced") await store.delete("queue", sale.id);
}
