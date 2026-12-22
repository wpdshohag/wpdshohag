"use client";

import clsx from "clsx";
import { BookUser, ChartNoAxesColumn, House, Menu, Package, PackagePlus, ReceiptText, Settings, ShoppingBasket, Truck, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { SessionGate, useSession } from "@/lib/session";
import type { StringKey } from "@/lib/strings";
import { Logo } from "./logo";
import { Dialog, LoadError } from "./ui";

type Item = { href: string; label: StringKey; icon: typeof House; needs?: string };
const items: Item[] = [
  { href: "/", label: "nav.home", icon: House },
  { href: "/sales", label: "nav.sales", icon: ReceiptText, needs: "sell" },
  { href: "/customers", label: "nav.customers", icon: BookUser, needs: "collect_due" },
  { href: "/products", label: "nav.products", icon: Package },
  { href: "/purchases", label: "nav.purchases", icon: PackagePlus, needs: "manage_purchases" },
  { href: "/suppliers", label: "nav.suppliers", icon: Truck, needs: "manage_purchases" },
  { href: "/expenses", label: "nav.expenses", icon: Wallet, needs: "manage_expenses" },
  { href: "/reports", label: "nav.reports", icon: ChartNoAxesColumn, needs: "view_reports" },
  { href: "/settings", label: "nav.settings", icon: Settings },
];

export function Shell({ children }: { children: ReactNode }) {
  return (
    <SessionGate
      fallback={<div className="grid min-h-dvh place-items-center" aria-busy="true"><Logo size={44} /></div>}
      failed={(error, retry) => <main className="mx-auto max-w-lg pt-24"><LoadError error={error} retry={retry} /></main>}
    >
      <Frame>{children}</Frame>
    </SessionGate>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { t } = useI18n();
  const { shop, can, me } = useSession();
  const [more, setMore] = useState(false);
  const allowed = items.filter((item) => !item.needs || can(item.needs));
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  const link = (item: Item, onClick?: () => void) => (
    <Link key={item.href} href={item.href} onClick={onClick} aria-current={active(item.href) ? "page" : undefined}
      className={clsx("flex min-h-11 items-center gap-3 rounded-md px-3", active(item.href) ? "bg-green-soft font-semibold text-green-deep" : "text-ink-2 hover:bg-sunk hover:text-ink")}>
      <item.icon size={19} strokeWidth={1.9} aria-hidden /> {t(item.label)}
    </Link>
  );
  const tab = "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-sm";
  const tabs: Item[] = [
    { href: "/", label: "nav.home.short", icon: House },
    { href: "/customers", label: "nav.customers.short", icon: BookUser, needs: "collect_due" },
    { href: "/pos", label: "nav.pos.short", icon: ShoppingBasket, needs: "sell" },
    { href: "/products", label: "nav.products.short", icon: Package },
  ];

  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="no-print sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-line bg-sheet p-3 lg:flex">
        <div className="mb-4 flex items-center gap-2.5 px-2 pt-2">
          <Logo size={30} />
          <div className="min-w-0">
            <p className="truncate leading-tight font-bold">{shop.name}</p>
            <p className="truncate text-sm text-ink-2">{me.name}, {t(`role.${shop.role}` as StringKey)}</p>
          </div>
        </div>
        {can("sell") && (
          <Link href="/pos" className="mb-3 flex min-h-12 items-center justify-center gap-2 rounded-md bg-green text-lg font-semibold text-sheet hover:bg-green-deep">
            <ShoppingBasket size={20} aria-hidden /> {t("nav.pos")}
          </Link>
        )}
        <nav className="space-y-0.5">{allowed.map((item) => link(item))}</nav>
      </aside>

      <main className="min-w-0 pb-20 lg:pb-10">{children}</main>

      <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-sheet pb-[env(safe-area-inset-bottom)] lg:hidden">
        {tabs.filter((item) => !item.needs || can(item.needs)).map((item) => (
          <Link key={item.href} href={item.href} aria-current={active(item.href) ? "page" : undefined}
            className={clsx(tab, active(item.href) ? "font-semibold text-green-deep" : "text-ink-2")}>
            <item.icon size={21} strokeWidth={active(item.href) ? 2.3 : 1.8} aria-hidden /> {t(item.label)}
          </Link>
        ))}
        <button type="button" className={clsx(tab, "text-ink-2")} onClick={() => setMore(true)}>
          <Menu size={21} strokeWidth={1.8} aria-hidden /> {t("nav.more")}
        </button>
      </nav>
      {more && <Dialog title={shop.name} onClose={() => setMore(false)}><nav className="space-y-1">{allowed.map((item) => link(item, () => setMore(false)))}</nav></Dialog>}
    </div>
  );
}
