import { addNetworkStateListener } from "expo-network";
import { useMutation, useQuery, useQueryClient, type UseMutationOptions } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState } from "react-native";
import type { AppInfo, Branch, Me, Shop, ShopDetails } from "@web/api";
import { api, currentBranch, currentShop, getConnection, isUnreachable, rememberBranch, rememberShop, watchConnection } from "./api";
import { queuedSales, recallMe, rememberMe, type Place, type QueuedSale } from "./store";
import { refreshSnapshot, syncQueue, watchQueue } from "./till";

/** Who is signed in. Without internet it is the person this phone last knew, so the till still opens. */
async function loadMe(): Promise<Me> {
  try {
    const { data } = await api<{ data: Me }>("GET", "auth/me", undefined, { timeout: 10_000 });
    await rememberMe(data).catch(() => {});
    return data;
  } catch (error) {
    const known = isUnreachable(error) ? await recallMe().catch(() => undefined) : undefined;
    if (known) return known;
    throw error;
  }
}
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: loadMe, retry: false, staleTime: 300_000 });

type Session = {
  me: Me; shop: Shop; can: (permission: string) => boolean; switchShop: (id: string) => void;
  /** The open branch and those this person can open. Both are empty for a shop with one branch. */
  branch: Branch | null; branches: Branch[]; switchBranch: (id: string) => void;
  /** Where the till works, for what it keeps on this phone. */
  place: Place;
};
const Context = createContext<Session | null>(null);
export function useSession() {
  const session = useContext(Context);
  if (!session) throw new Error("useSession needs SessionProvider");
  return session;
}

export function SessionProvider({ me, children }: { me: Me; children: ReactNode }) {
  const client = useQueryClient();
  const [shopId, setShopId] = useState(currentShop);
  const [branchId, setBranchId] = useState<string | null>(null);
  // A shop that started again on another device goes on under its new books.
  const shop = me.shops.find((s) => s.id === shopId) ?? me.shops.find((s) => s.earlier?.includes(shopId ?? "")) ?? me.shops[0];
  if (currentShop() !== shop.id) rememberShop(shop.id);
  const branches = useMemo(() => ((shop.branches?.length ?? 0) > 1 ? shop.branches! : []), [shop]);
  const branch = branches.find((b) => b.id === (branchId ?? currentBranch(shop.id))) ?? branches[0] ?? null;
  if (currentBranch(shop.id) !== (branch?.id ?? null)) rememberBranch(shop.id, branch?.id ?? null);

  const value = useMemo<Session>(() => {
    const refresh = () => client.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    return {
      me, shop, branch, branches,
      place: { userId: me.id, shopId: shop.id, branchId: branch?.id },
      can: (permission) => shop.permissions.includes(permission),
      switchShop: (id) => { rememberShop(id); setShopId(id); setBranchId(null); refresh(); },
      switchBranch: (id) => { rememberBranch(shop.id, id); setBranchId(id); refresh(); },
    };
  }, [me, shop, branch, branches, client]);
  return <Context value={value}>{children}</Context>;
}

/** The open shop with its rules, plan and connected services. */
export const useShopDetails = () => useQuery({ queryKey: ["shop"], queryFn: () => api<{ data: ShopDetails & { setup?: Record<"product" | "customer" | "sale", boolean> } }>("GET", "shop").then((r) => r.data) });

/** A write to the API. Every shop figure may change afterwards, so all shop queries refresh. */
export function useSave<Result, Input = void>(run: (input: Input) => Promise<Result>, options: Omit<UseMutationOptions<Result, unknown, Input>, "mutationFn"> = {}) {
  const client = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: run,
    // Without this, a save would wait silently for the connection instead of saying that there is none.
    networkMode: "always",
    onSuccess: async (...args) => {
      void client.invalidateQueries();
      await options.onSuccess?.(...args);
    },
  });
}

/** One ID per form, kept across retries so the server can recognise a repeat. */
export const newClientId = () => randomUUID();

export const useOnline = () => useSyncExternalStore(watchConnection, getConnection).online;

const NONE: QueuedSale[] = [];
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
export function useOfflineKeeper(onSent: (count: number) => void) {
  const client = useQueryClient();
  const { place, can } = useSession();
  const sells = can("sell");
  const collects = can("collect_due");
  const work = useCallback(async () => {
    const sent = await syncQueue(place.userId).catch(() => 0);
    if (sent) {
      onSent(sent);
      void client.invalidateQueries();
    }
    if (sells) await refreshSnapshot(place, collects, sent > 0).catch(() => {});
  }, [client, place, sells, collects, onSent]);

  useEffect(() => {
    void work();
    const timer = setInterval(() => { if (AppState.currentState === "active") void work(); }, 30_000);
    const app = AppState.addEventListener("change", (state) => { if (state === "active") { void work(); void client.invalidateQueries({ refetchType: "active" }); } });
    const network = addNetworkStateListener((state) => { if (state.isInternetReachable) void work(); });
    return () => { clearInterval(timer); app.remove(); network.remove(); };
  }, [work, client]);
}

/** What the server says about the app itself: the newest version, and whether Google is set up. */
export const useAppInfo = () => useQuery({ queryKey: ["app"], staleTime: 6 * 3600_000, retry: false, queryFn: () => api<{ data: AppInfo }>("GET", "app").then((r) => r.data) });
