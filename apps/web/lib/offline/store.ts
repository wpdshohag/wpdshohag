import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Me, Party, Product, Sale } from "../api";

/** The body of POST /sales. It is stored and sent again exactly as it was first tried. */
export type SaleBody = {
  client_id: string; customer_id: string | null; new_customer?: { name: string; phone: string }; due_date?: string | null; invoice_discount: string;
  items: { variant_id: string | null; name?: string; quantity: string; unit_price: string; serials?: string[] }[];
  instalments?: { due_on: string; amount: string }[];
  payments: { method: string; amount: string; reference?: string | null }[];
  offline?: true; sold_at?: string;
};
export type QueuedSale = {
  id: string; userId: string; shopId: string; soldAt: string; body: SaleBody; view: Sale;
  state: "pending" | "failed" | "synced"; error?: { code: string; message: string; details: Record<string, string> }; serverId?: string;
};
export type Snapshot = {
  key: string; at: number; shop: Sale["shop"]; products: Product[]; customers: Party[]; categories: { id: string; name: string }[];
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

export const snapshotKey = (userId: string, shopId: string) => `${userId}:${shopId}`;

/** Keeps who is signed in, so the till opens without internet. Another person's copied lists are wiped. */
export async function rememberMe(me: Me) {
  const store = await db();
  const before = await store.get("me", "me");
  if (before && before.id !== me.id) await store.clear("snapshots");
  await store.put("me", me, "me");
}
export const recallMe = async () => (await db()).get("me", "me");
export const saveSnapshot = async (snapshot: Snapshot) => { await (await db()).put("snapshots", snapshot); };
export const loadSnapshot = async (userId: string, shopId: string) => (await db()).get("snapshots", snapshotKey(userId, shopId));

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
