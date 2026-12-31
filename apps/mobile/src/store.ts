import type { Me } from "@web/api";
import { snapshotKey, type Place, type QueuedSale, type Snapshot } from "@web/offline/model";
import { ids, read, readAll, remove, write } from "./disk";
import { forgetLogo } from "./logo-copy";

/** What the till keeps on this phone. Protocol: apps/docs/offline-sync.md. */
export * from "@web/offline/model";

/** Keeps who is signed in, so the till opens without internet. Another person's copied lists are wiped. */
export async function rememberMe(me: Me) {
  const before = await read<Me>("me", "me");
  // So are the lists of a shop this person left, or of books that were closed.
  const shops = new Set(me.shops.map((shop) => shop.id));
  for (const kind of ["snapshot", "draft"] as const) {
    for (const key of await ids(kind)) if ((before && before.id !== me.id) || !shops.has(key.split(":")[1])) await remove(kind, key);
  }
  await write("me", "me", me);
}
export const recallMe = () => read<Me>("me", "me");

/** The copy is read for every search while offline, so the last one stays in memory. */
let last: Snapshot | undefined;
export async function saveSnapshot(snapshot: Snapshot) { await write("snapshot", snapshot.key, snapshot); last = snapshot; }
export async function loadSnapshot(place: Place): Promise<Snapshot | undefined> {
  const key = snapshotKey(place);
  if (last?.key !== key) last = await read<Snapshot>("snapshot", key);
  return last;
}

export const queuedSales = async () => (await readAll<QueuedSale>("queue")).sort((a, b) => a.soldAt.localeCompare(b.soldAt));
export const queuedSale = (id: string) => read<QueuedSale>("queue", id);
export const putQueued = (sale: QueuedSale) => write("queue", sale.id, sale);
export const removeQueued = (id: string) => remove("queue", id);

/** On logout everything copied from the server goes. Unsent sales are never removed here. */
export async function forgetPhone() {
  last = undefined;
  forgetLogo();
  for (const kind of ["me", "snapshot", "draft"] as const) for (const id of await ids(kind)) await remove(kind, id);
  for (const sale of await queuedSales()) if (sale.state === "synced") await removeQueued(sale.id);
}
