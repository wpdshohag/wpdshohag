"use client";

import clsx from "clsx";
import { ArrowDownUp, BadgeCheck, Banknote, CalendarCheck, ChevronRight, HandCoins, MessageCircleQuestion, BookUser, ChartNoAxesColumn, CircleHelp, House, Menu, Package, PackagePlus, ReceiptText, Settings, ShoppingBasket, Store, Truck, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useCallback, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { useOfflineKeeper, useOnline, useQueue } from "@/lib/offline/hooks";
import { SessionGate, useSession } from "@/lib/session";
import { useShopLogo } from "@/lib/shop-logo";
import type { StringKey } from "@/lib/strings";
import { Invitations, PasswordForm } from "./account-gate";
import { BranchSwitch } from "./branches";
import { Logo } from "./logo";
import { NoticeBell } from "./notices";
import { PageSlide, TitleSlot, useKeyboard } from "./phone-frame";
import { useToast } from "./providers";
import { ShopLogo } from "./shop-profile";
import { TopBar } from "./top-bar";
import { Dialog, LoadError } from "./ui";

type Item = { href: string; also?: string[]; label: StringKey; icon: typeof House; needs?: string };
const items: Item[] = [
  { href: "/", label: "nav.home", icon: House },
  { href: "/sales", also: ["/quotes", "/deliveries"], label: "nav.sales", icon: ReceiptText, needs: "sell" },
  { href: "/customers", label: "nav.customers", icon: BookUser, needs: "collect_due" },
  { href: "/products", also: ["/transfers"], label: "nav.products", icon: Package },
  { href: "/purchases", label: "nav.purchases", icon: PackagePlus, needs: "manage_purchases" },
  { href: "/suppliers", label: "nav.suppliers", icon: Truck, needs: "manage_purchases" },
  { href: "/expenses", label: "nav.expenses", icon: Wallet, needs: "manage_expenses" },
  { href: "/cash", label: "nav.cash", icon: Banknote, needs: "manage_cash" },
  { href: "/reports", also: ["/vat"], label: "nav.reports", icon: ChartNoAxesColumn, needs: "view_reports" },
  { href: "/assistant", label: "nav.assistant", icon: MessageCircleQuestion },
  { href: "/team", label: "nav.team", icon: Users, needs: "manage_shop" },
  { href: "/attendance", label: "nav.attendance", icon: CalendarCheck, needs: "mark_attendance" },
  { href: "/payroll", label: "nav.payroll", icon: HandCoins, needs: "manage_payroll" },
  { href: "/data", label: "nav.data", icon: ArrowDownUp, needs: "manage_shop" },
  { href: "/plan", label: "nav.subscription", icon: BadgeCheck, needs: "manage_shop" },
  { href: "/settings", label: "nav.settings", icon: Settings },
  { href: "/support", label: "nav.support", icon: CircleHelp },
];

export function Shell({ children }: { children: ReactNode }) {
  return (
    <SessionGate
      fallback={<div className="grid min-h-dvh place-items-center" aria-busy="true"><Logo size={44} /></div>}
      before={(me) => {
        const step = me.must_change_password ? <PasswordForm first /> : me.shops.length === 0 && me.invitations.length > 0 ? <Invitations me={me} /> : null;
        return step && <main className="mx-auto max-w-sm px-5 pt-16"><div className="mb-8"><Logo size={36} /></div>{step}</main>;
      }}
      failed={(error, retry) => <main className="mx-auto max-w-lg pt-24"><LoadError error={error} retry={retry} /></main>}
    >
      <Frame>{children}</Frame>
    </SessionGate>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { t } = useI18n();
  const { shop, can, me, branch, place } = useSession();
  const [more, setMore] = useState(false);
  const logo = useShopLogo();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useKeyboard();
  const toast = useToast();
  useOfflineKeeper(place, shop, useCallback((count: number) => toast(t("offline.synced", { count })), [toast, t]));
  const allowed = items.filter((item) => !item.needs || can(item.needs));
  const active = ({ href, also = [] }: Item) => (href === "/" ? path === "/" : [href, ...also].some((start) => path.startsWith(start)));

  const link = (item: Item, onClick?: () => void) => (
    <Link key={item.href} href={item.href} onClick={onClick} aria-current={active(item) ? "page" : undefined}
      className={clsx("flex min-h-11 items-center gap-3 rounded-md px-3", active(item) ? "bg-brand-soft font-semibold text-brand-ink" : "text-ink-2 hover:bg-sunk hover:text-ink")}>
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
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <aside className="under-awning no-print sticky top-0 z-10 hidden h-dvh p-3 pr-0 lg:block">
        <div className="glass flex h-full flex-col overflow-y-auto rounded-lg p-3 [scrollbar-width:thin]">
        <Link href="/settings" title={t(can("manage_shop") ? "profile.open" : "profile.own")} className="mb-3 flex items-center gap-2.5 rounded-md px-2 py-2 hover:bg-sunk">
          {logo ? <ShopLogo image={logo} className="size-9" /> : <Logo size={30} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate leading-tight font-bold">{shop.name}</span>
            <span className="block truncate text-sm text-ink-2">{me.name}, {t(`role.${shop.role}` as StringKey)}</span>
          </span>
        </Link>
        <BranchSwitch className="mb-3" />
        {can("sell") && (
          <Link href="/pos" className="mb-3 flex min-h-12 items-center justify-center gap-2 rounded-md bg-brand text-lg font-semibold text-on-brand hover:bg-brand-hover">
            <ShoppingBasket size={20} aria-hidden /> {t("nav.pos")}
          </Link>
        )}
        <nav className="space-y-0.5">{allowed.map((item) => link(item))}</nav>
        </div>
      </aside>

      <main className="relative min-w-0 pb-[calc(6.5rem+var(--bottom))] lg:pb-10 lg:[--bar:5.75rem] lg:has-[[data-offline-bar]]:[--bar:8.5rem]">
        <TopBar titleRef={setSlot}><NoticeBell key={shop.id} /></TopBar>
        <OfflineBar />
        <TitleSlot value={slot}><PageSlide><Fragment key={branch?.id}>{children}</Fragment></PageSlide></TitleSlot>
      </main>

      <nav className="tabs glass no-print fixed inset-x-3 bottom-[calc(0.6rem+var(--bottom))] z-30 flex rounded-lg px-1 lg:hidden">
        {tabs.filter((item) => !item.needs || can(item.needs)).map((item) => (
          <Link key={item.href} href={item.href} aria-current={active(item) ? "page" : undefined}
            className={clsx(tab, active(item) ? "font-semibold text-brand-ink" : "text-ink-2")}>
            {item.href === "/pos"
              ? <span className="-mt-5 grid size-11 place-items-center rounded-full bg-brand text-on-brand shadow-[0_6px_14px_-4px_rgb(168_64_0/0.6)]"><item.icon size={22} aria-hidden /></span>
              : <item.icon size={21} strokeWidth={active(item) ? 2.3 : 1.8} aria-hidden />}
            {t(item.label)}
          </Link>
        ))}
        <button type="button" className={clsx(tab, "text-ink-2")} onClick={() => setMore(true)}>
          <Menu size={21} strokeWidth={1.8} aria-hidden /> {t("nav.more")}
        </button>
      </nav>
      {more && <Dialog title={shop.name} onClose={() => setMore(false)}>
        <Link href="/settings" onClick={() => setMore(false)} className="mb-3 flex min-h-14 items-center gap-3 rounded-md bg-sunk px-3 py-2">
          {logo ? <ShopLogo image={logo} className="size-10" /> : <Store size={21} strokeWidth={1.9} className="mx-2 shrink-0 text-ink-2" aria-hidden />}
          <span className="min-w-0 flex-1">
            <span className="block leading-tight font-semibold">{t(can("manage_shop") ? "profile.open" : "profile.own")}</span>
            <span className="block truncate text-sm text-ink-2">{me.name}, {t(`role.${shop.role}` as StringKey)}</span>
          </span>
          <ChevronRight size={19} className="shrink-0 text-ink-3" aria-hidden />
        </Link>
        <BranchSwitch className="mb-3" /><nav className="space-y-1">{allowed.map((item) => link(item, () => setMore(false)))}</nav>
      </Dialog>}
    </div>
  );
}

/** One line at the top when the internet is gone, or when a sale on this device needs attention. */
function OfflineBar() {
  const { t } = useI18n();
  const { me, can } = useSession();
  const online = useOnline();
  const mine = useQueue().filter((sale) => sale.userId === me.id);
  const pending = mine.filter((sale) => sale.state === "pending").length;
  const failed = mine.filter((sale) => sale.state === "failed").length;
  if (online && !pending && !failed) return null;
  return (
    <div role="status" data-offline-bar className={clsx("no-print mx-3 flex flex-wrap items-center gap-x-4 gap-y-0.5 rounded-md px-4 py-2 font-medium lg:mx-8 lg:h-11 lg:flex-nowrap lg:px-5 lg:py-0 lg:whitespace-nowrap", failed ? "bg-khata-soft text-khata" : "bg-amber-soft text-amber")}>
      {!online && <span>{t(can("sell") ? "offline.banner" : "offline.banner.plain")}</span>}
      {(pending > 0 || failed > 0) && <Link href="/waiting" className="underline underline-offset-4">{failed ? t("offline.failed", { count: failed }) : t("offline.waiting", { count: pending })}</Link>}
    </div>
  );
}
