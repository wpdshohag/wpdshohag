"use client";

import clsx from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { Button, LoadError } from "@/components/ui";
import { useWords, type Admin } from "@/lib/admin";
import { api, ApiError } from "@/lib/api";
import { useSave } from "@/lib/session";

/** The platform's own panel. The server checks every request; this only decides what to show. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const { w, language, setLanguage } = useWords();
  const path = usePathname();
  const router = useRouter();
  const client = useQueryClient();
  const me = useQuery({ queryKey: ["admin", "me"], retry: false, queryFn: () => api<{ data: Admin }>("GET", "admin/me").then((r) => r.data) });
  const logout = useSave(() => api("POST", "admin/logout"), { onSuccess: () => { client.clear(); router.replace("/admin/login"); } });
  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => { if (signedOut) router.replace("/admin/login"); }, [signedOut, router]);
  if (me.error && !signedOut) return <main className="mx-auto max-w-lg pt-24"><LoadError error={me.error} retry={() => me.refetch()} /></main>;
  if (!me.data) return <div className="grid min-h-dvh place-items-center" aria-busy="true"><Logo size={44} /></div>;
  const links = [["/admin", w("সারসংক্ষেপ", "Overview")], ["/admin/payments", w("টাকা", "Payments")], ["/admin/shops", w("দোকান", "Shops")], ["/admin/tickets", w("প্রশ্ন", "Questions")], ["/admin/settings", w("সেটিংস", "Settings")]] as const;
  return (
    <div className="min-h-dvh pb-12">
      <header className="border-b border-line bg-ink text-page">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 px-4 lg:px-8">
          <span className="py-3 font-bold">DokanOS <span className="font-normal opacity-75">{w("পরিচালনা", "admin")}</span></span>
          <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto max-md:order-last max-md:w-full max-md:flex-none">
            {links.map(([href, label]) => {
              const active = href === "/admin" ? path === href : path.startsWith(href);
              return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={clsx("flex min-h-11 items-center border-b-2 px-3 whitespace-nowrap", active ? "border-current font-semibold" : "border-transparent opacity-80 hover:opacity-100")}>{label}</Link>;
            })}
          </nav>
          <div className="ml-auto flex items-center gap-1 text-sm">
            <span className="max-w-40 truncate max-sm:hidden">{me.data.name}</span>
            <button type="button" className="min-h-11 px-2" onClick={() => setLanguage(language === "bn" ? "en" : "bn")}>{language === "bn" ? "English" : "বাংলা"}</button>
            <Button look="quiet" className="text-page! hover:bg-transparent hover:underline" busy={logout.isPending} onClick={() => logout.mutate()}>{w("বের হন", "Sign out")}</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl">{children}</main>
    </div>
  );
}
