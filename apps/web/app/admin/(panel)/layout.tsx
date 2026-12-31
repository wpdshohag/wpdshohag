"use client";

import clsx from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, House, Menu, MessageCircleQuestion, Settings, Store, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { ThemeButton } from "@/components/theme-button";
import { Button, Dialog, LoadError } from "@/components/ui";
import { useWaiting, useWords, type Admin } from "@/lib/admin";
import { api, ApiError } from "@/lib/api";
import { useSave } from "@/lib/session";

type Item = { href: string; label: string; icon: LucideIcon; waiting?: number };

/** The platform's own panel. The server checks every request; this only decides what to show. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const { w } = useWords();
  const router = useRouter();
  const me = useQuery({ queryKey: ["admin", "me"], retry: false, queryFn: () => api<{ data: Admin }>("GET", "admin/me").then((r) => r.data) });
  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => { if (signedOut) router.replace("/admin/login"); }, [signedOut, router]);
  if (me.error && !signedOut) return <main className="mx-auto max-w-lg pt-24"><LoadError error={me.error} retry={() => me.refetch()} /></main>;
  if (!me.data) return <div className="grid min-h-dvh place-items-center" aria-busy="true" aria-label={w("খুলছে", "Opening")}><Logo size={44} /></div>;
  return <Frame me={me.data}>{children}</Frame>;
}

function Frame({ me, children }: { me: Admin; children: ReactNode }) {
  const { w, count, language, setLanguage } = useWords();
  const path = usePathname();
  const router = useRouter();
  const client = useQueryClient();
  const [more, setMore] = useState(false);
  const waiting = useWaiting().data;
  const logout = useSave(() => api("POST", "admin/logout"), { onSuccess: () => { client.clear(); router.replace("/admin/login"); } });

  const daily: Item[] = [
    { href: "/admin", label: w("সারসংক্ষেপ", "Overview"), icon: House },
    { href: "/admin/payments", label: w("টাকা", "Payments"), icon: Wallet, waiting: waiting?.payments },
    { href: "/admin/shops", label: w("দোকান", "Shops"), icon: Store },
    { href: "/admin/tickets", label: w("প্রশ্ন", "Questions"), icon: MessageCircleQuestion, waiting: waiting?.tickets },
  ];
  const rare: Item[] = [
    { href: "/admin/activity", label: w("আমরা যা করেছি", "What we did"), icon: History },
    { href: "/admin/settings", label: w("সেটিংস", "Settings"), icon: Settings },
  ];
  const active = (href: string) => (href === "/admin" ? path === href : path.startsWith(href));
  const badge = (item: Item) => !!item.waiting && <span className="num min-w-5 rounded-sm bg-amber px-1 text-center text-xs leading-5 font-semibold text-sheet" aria-label={w(`${count(item.waiting)}টি বাকি`, `${item.waiting} waiting`)}>{count(item.waiting)}</span>;
  const link = (item: Item, onClick?: () => void) => (
    <Link key={item.href} href={item.href} onClick={onClick} aria-current={active(item.href) ? "page" : undefined}
      className={clsx("flex min-h-11 items-center gap-3 rounded-md px-3", active(item.href) ? "bg-brand-soft font-semibold text-brand-ink" : "text-ink-2 hover:bg-sunk hover:text-ink")}>
      <item.icon size={19} strokeWidth={1.9} aria-hidden /><span className="flex-1">{item.label}</span>{badge(item)}
    </Link>
  );
  const tab = "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-sm";
  const account = (
    <div className="flex items-center gap-1">
      <button type="button" className="min-h-11 flex-1 rounded-md px-3 text-left text-ink-2 hover:bg-sunk hover:text-ink" onClick={() => setLanguage(language === "bn" ? "en" : "bn")}>{language === "bn" ? "English" : "বাংলা"}</button>
      <ThemeButton />
      <Button look="quiet" className="px-3 whitespace-nowrap text-ink-2! hover:bg-sunk" busy={logout.isPending} onClick={() => logout.mutate()}>{w("বের হন", "Sign out")}</Button>
    </div>
  );
  const who = <div className="min-w-0"><p className="leading-tight font-bold">{w("Khatapati পরিচালনা", "Khatapati admin")}</p><p className="truncate text-sm text-ink-2">{me.name}</p></div>;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <aside className="under-awning sticky top-0 z-10 hidden h-dvh p-3 pr-0 lg:block"><div className="glass menu-scroll flex h-full flex-col overflow-y-auto rounded-lg p-3">
        <div className="mb-5 flex items-center gap-2.5 px-2 pt-2"><Logo size={30} />{who}</div>
        <nav className="flex-1 space-y-0.5">{daily.map((item) => link(item))}<hr className="my-3 border-line" />{rare.map((item) => link(item))}</nav>
        <div className="border-t border-line pt-2">{account}</div>
      </div></aside>
      <main className="min-w-0 pb-28 lg:pb-14">
        <div aria-hidden className="under-awning relative hidden h-[4.5rem] lg:block" />
        <div className="under-awning relative px-3 pt-2 pb-6 lg:hidden"><div className="glass flex items-center gap-2.5 rounded-lg px-4 py-2"><Logo size={28} />{who}</div></div>
        <div className="mx-auto max-w-[88rem]">{children}</div>
      </main>
      <nav className="glass fixed inset-x-3 bottom-[calc(0.6rem+env(safe-area-inset-bottom))] z-30 flex rounded-lg px-1 lg:hidden">
        {daily.map((item) => (
          <Link key={item.href} href={item.href} aria-current={active(item.href) ? "page" : undefined} className={clsx(tab, active(item.href) ? "font-semibold text-brand-ink" : "text-ink-2")}>
            <item.icon size={21} strokeWidth={active(item.href) ? 2.3 : 1.8} aria-hidden />{item.label}<span className="absolute top-1 left-1/2 ml-2">{badge(item)}</span>
          </Link>
        ))}
        <button type="button" className={clsx(tab, rare.some((item) => active(item.href)) ? "font-semibold text-brand-ink" : "text-ink-2")} onClick={() => setMore(true)}><Menu size={21} strokeWidth={1.8} aria-hidden />{w("আরও", "More")}</button>
      </nav>
      {more && <Dialog title={me.name} onClose={() => setMore(false)}><nav className="space-y-1">{rare.map((item) => link(item, () => setMore(false)))}</nav><div className="mt-3 border-t border-line pt-3">{account}</div></Dialog>}
    </div>
  );
}
