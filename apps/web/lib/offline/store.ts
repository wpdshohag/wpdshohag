import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Me } from "../api";
import { snapshotKey, type Place, type QueuedSale, type Snapshot } from "./model";

export * from "./model";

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
  localStorage.removeItem("dokanos.logo");
  const store = await db();
  await store.clear("me");
  await store.clear("snapshots");
  for (const sale of await store.getAll("queue")) if (sale.state === "synced") await store.delete("queue", sale.id);
}
