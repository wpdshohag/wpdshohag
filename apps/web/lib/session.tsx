"use client";

import { useMutation, useQuery, useQueryClient, type UseMutationOptions } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, currentShop, rememberShop, type Me, type Shop } from "./api";

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api<{ data: Me }>("GET", "auth/me").then((r) => r.data), retry: false, staleTime: 300_000 });

type Session = { me: Me; shop: Shop; can: (permission: string) => boolean; switchShop: (id: string) => void };
const Context = createContext<Session | null>(null);

export function useSession() {
  const session = useContext(Context);
  if (!session) throw new Error("useSession needs SessionGate");
  return session;
}

/** Shows shop screens only to a signed-in member. The server checks every request again. */
export function SessionGate({ children, fallback, failed }: { children: ReactNode; fallback: ReactNode; failed: (error: unknown, retry: () => void) => ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const client = useQueryClient();
  const [shopId, setShopId] = useState<string | null>(null);

  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  const shops = me.data?.shops;
  const shop = shops?.find((s) => s.id === (shopId ?? currentShop())) ?? shops?.[0];
  if (shop && typeof window !== "undefined" && currentShop() !== shop.id) rememberShop(shop.id);

  useEffect(() => {
    if (signedOut) router.replace("/login");
    else if (shops && shops.length === 0) router.replace("/setup");
  }, [signedOut, shops, router]);

  if (me.error && !signedOut) return failed(me.error, () => me.refetch());
  if (!me.data || !shop) return fallback;
  return (
    <Context value={{
      me: me.data, shop,
      can: (permission) => shop.permissions.includes(permission),
      switchShop: (id) => {
        rememberShop(id);
        setShopId(id);
        client.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      },
    }}>{children}</Context>
  );
}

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
