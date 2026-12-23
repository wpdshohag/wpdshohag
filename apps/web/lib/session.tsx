"use client";

import { useMutation, useQuery, useQueryClient, type UseMutationOptions } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, currentBranch, currentShop, isUnreachable, rememberBranch, rememberShop, type Branch, type Me, type Shop, type ShopDetails } from "./api";
import { recallMe, rememberMe, type Place } from "./offline/store";

/** Who is signed in. Without internet it is the person this device last knew, so the till still opens. */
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
  /** Where the till works, for what it keeps on this device. */
  place: Place;
};
const Context = createContext<Session | null>(null);

export function useSession() {
  const session = useContext(Context);
  if (!session) throw new Error("useSession needs SessionGate");
  return session;
}

/** Shows shop screens only to a signed-in member. The server checks every request again. */
export function SessionGate({ children, fallback, before, failed }: { children: ReactNode; fallback: ReactNode; before: (me: Me) => ReactNode | null; failed: (error: unknown, retry: () => void) => ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const client = useQueryClient();
  const [shopId, setShopId] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);

  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  const shops = me.data?.shops;
  const wanted = shopId ?? currentShop() ?? "";
  // A shop that started again on another device goes on under its new books.
  const shop = shops?.find((s) => s.id === wanted) ?? shops?.find((s) => s.earlier?.includes(wanted)) ?? shops?.[0];
  if (shop && typeof window !== "undefined" && currentShop() !== shop.id) rememberShop(shop.id);
  const several = (shop?.branches?.length ?? 0) > 1;
  const branches = several ? shop!.branches! : [];
  const branch = branches.find((b) => b.id === (branchId ?? currentBranch(shop!.id))) ?? branches[0] ?? null;
  // Someone tied to one branch opens that one without a choice, and a branch that is gone is forgotten.
  if (shop && typeof window !== "undefined" && currentBranch(shop.id) !== (branch?.id ?? null)) rememberBranch(shop.id, branch?.id ?? null);
  const refresh = () => client.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });

  // A password to choose or an invitation to answer comes before the shop.
  const first = me.data ? before(me.data) : null;
  const homeless = !!shops && shops.length === 0 && !first;
  useEffect(() => {
    if (signedOut) router.replace("/login");
    else if (homeless) router.replace("/setup");
  }, [signedOut, homeless, router]);

  if (me.error && !signedOut) return failed(me.error, () => me.refetch());
  if (first) return first;
  if (!me.data || !shop) return fallback;
  return (
    <Context value={{
      me: me.data, shop, branch, branches,
      place: { userId: me.data.id, shopId: shop.id, branchId: branch?.id },
      can: (permission) => shop.permissions.includes(permission),
      switchShop: (id) => {
        rememberShop(id);
        setShopId(id);
        setBranchId(null);
        refresh();
      },
      switchBranch: (id) => {
        rememberBranch(shop.id, id);
        setBranchId(id);
        refresh();
      },
    }}>{children}</Context>
  );
}

/** The open shop with its rules, plan and connected services. */
export const useShopDetails = () => useQuery({ queryKey: ["shop"], queryFn: () => api<{ data: ShopDetails }>("GET", "shop").then((r) => r.data) });

/** A write to the API. Every shop figure may change afterwards, so all shop queries refresh. */
export function useSave<Result, Input = void>(run: (input: Input) => Promise<Result>, options: Omit<UseMutationOptions<Result, unknown, Input>, "mutationFn"> = {}) {
  const client = useQueryClient();
  return useMutation({
    ...options,
    mutationFn: run,
    onSuccess: async (...args) => {
      void client.invalidateQueries();
      await options.onSuccess?.(...args);
    },
  });
}

/** One ID per form, kept across retries so the server can recognise a repeat. */
export const newClientId = () => crypto.randomUUID();
