"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getConnection, watchConnection, type Shop } from "../api";
import { queuedSales, type Place, type QueuedSale } from "./store";
import { announceQueue, refreshSnapshot, syncQueue, watchQueue } from "./sync";

const NONE: QueuedSale[] = [];
const online = { online: true, since: 0 };
export const useOnline = () => useSyncExternalStore(watchConnection, getConnection, () => online).online;

export function useQueue(): QueuedSale[] {
  const [sales, setSales] = useState(NONE);
  useEffect(() => {
    let current = true;
    const read = () => void queuedSales().then((rows) => { if (current) setSales(rows); }).catch(() => {});
    read();
    const stop = watchQueue(read);
    return () => { current = false; stop(); };
  }, []);
  return sales;
}

/** Sends waiting sales and keeps the till's copied lists fresh while the app is open. */
export function useOfflineKeeper({ userId, shopId, branchId }: Place, shop: Shop, onSent: (count: number) => void) {
  const client = useQueryClient();
  const sells = shop.permissions.includes("sell");
  const collects = shop.permissions.includes("collect_due");
  const work = useCallback(async () => {
    const sent = await syncQueue(userId).catch(() => 0);
    if (sent) {
      announceQueue();
      onSent(sent);
      void client.invalidateQueries();
    }
    if (sells) await refreshSnapshot({ userId, shopId, branchId }, collects, sent > 0).catch(() => {});
  }, [client, userId, shopId, branchId, sells, collects, onSent]);

  useEffect(() => {
    void work();
    const timer = setInterval(work, 30_000);
    const visible = () => { if (document.visibilityState === "visible") void work(); };
    window.addEventListener("online", work);
    document.addEventListener("visibilitychange", visible);
    return () => { clearInterval(timer); window.removeEventListener("online", work); document.removeEventListener("visibilitychange", visible); };
  }, [work]);
  return work;
}
