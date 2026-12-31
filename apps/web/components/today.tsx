"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { BranchSwitch, ScopeChoice, type Scope } from "@/components/branches";
import { DailyChart } from "@/components/daily-chart";
import { Loading, LoadError, Tag } from "@/components/ui";
import { api, type Daily, type Flow, type Method, type ProfitLoss, type TopProduct } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa } from "@/lib/money";
import { useSession, useShopDetails } from "@/lib/session";
import type { StringKey } from "@/lib/strings";

type Dashboard = {
  date: string; low_stock: number; expiring: number; promised_today?: number; to_review?: number; sales_count?: number;
  recent?: { id: string; number: string; status: string; total: string; due: string; occurred_at: string; customer: string | null; products: string[] }[];
  today?: ProfitLoss; daily?: Daily[]; money_flow?: Flow[]; top_products?: TopProduct[];
  position?: { money: Record<Method, string>; receivable: string; payable: string; stock_value: string; with_couriers: string; wages_owed: string };
};

export function Today() {
  const { t, longDay } = useI18n();
  const { shop, branch } = useSession();
  const [scope, setScope] = useState<Scope>("here");
  const view = useQuery({ queryKey: ["dashboard", scope], placeholderData: (previous) => previous, queryFn: () => api<{ data: Dashboard }>("GET", `dashboard?branches=${scope}`).then((r) => r.data) });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <><div className="h-24" /><Loading /></>;
  const data = view.data;

  return (
    <>
      <header className="px-4 pt-5 pb-4 lg:px-8 lg:pt-7">
        <p className="text-ink-2 lg:hidden">{shop.name}</p>
        <h1 className="text-3xl leading-tight font-extrabold">{longDay(data.date)}</h1>
        {branch && <div className="mt-3 flex flex-wrap gap-3"><div className="w-full lg:hidden"><BranchSwitch /></div><ScopeChoice value={scope} onChange={setScope} /></div>}
      </header>
      <SetupSteps />
      {data.today && <TodaySum today={data.today} salesCount={data.sales_count ?? 0} />}
      {([["/customers?filter=promised", "home.promised", data.promised_today], ["/sales?status=review", "home.to_review", data.to_review], ["/products/expiry", "home.expiring", data.expiring], ["/products?filter=low", "home.low_stock", data.low_stock]] as const)
        .map(([href, label, count]) => !!count && (
          <Link key={href} href={href} className="flex min-h-12 items-center justify-between mx-3 mt-2.5 rounded-md bg-amber-soft px-4 font-medium text-amber lg:mx-8">
            {t(label, { count })} <ChevronRight size={18} aria-hidden />
          </Link>
        ))}

      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-start xl:pr-8">
        <div className="min-w-0">
          {data.daily && <section className="panel mt-4 px-4 pt-4 pb-3 lg:mt-6 lg:px-6"><DailyChart days={data.daily} title={t("home.last14")} /></section>}
          {data.recent && (
            <Section title={t("home.recent")} href="/sales">
              {data.recent.length === 0 ? <p className="px-4 py-6 text-ink-2 lg:px-8">{t("home.none_today")}</p> : <RecentSales rows={data.recent} />}
            </Section>
          )}
        </div>
        {data.position && data.money_flow && data.top_products && (
          <aside>
            <Section title={t("home.position")}>
              <dl className="divide-y divide-line px-4 lg:px-6">
                <Line href="/customers" label={t("home.receivable")} value={data.position.receivable} tone="khata" />
                <Line href="/suppliers" label={t("home.payable")} value={data.position.payable} />
                <Line href="/cash" label={t("home.cash")} value={data.position.money.cash} />
                {(["bkash", "nagad", "bank"] as const).filter((m) => !isZero(data.position!.money[m])).map((m) => <Line key={m} label={t(`method.${m}` as StringKey)} value={data.position!.money[m]} />)}
                <Line href="/products" label={t("home.stock_value")} value={data.position.stock_value} />
                {!isZero(data.position.with_couriers) && <Line href="/deliveries" label={t("home.with_couriers")} value={data.position.with_couriers} />}
                {!isZero(data.position.wages_owed) && <Line href="/payroll" label={t(data.position.wages_owed.startsWith("-") ? "home.wages_ahead" : "home.wages_owed")} value={data.position.wages_owed.replace("-", "")} />}
              </dl>
            </Section>
            {data.money_flow.some((f) => !isZero(f.received)) && (
              <Section title={t("home.received")}>
                <dl className="divide-y divide-line px-4 lg:px-6">
                  {data.money_flow.filter((f) => !isZero(f.received)).map((f) => <Line key={f.method} label={t(`method.${f.method}` as StringKey)} value={f.received} />)}
                </dl>
              </Section>
            )}
            {data.top_products.length > 0 && <Section title={t("home.top")}><TopProducts rows={data.top_products} /></Section>}
          </aside>
        )}
      </div>
    </>
  );
}

/** The day written out as a sum, so sales are never mistaken for profit. */
function TodaySum({ today, salesCount }: { today: ProfitLoss; salesCount: number }) {
  const { t, money } = useI18n();
  const vat = useShopDetails().data?.vat_rate;
  const costs = fromPaisa(paisa(today.expenses) + paisa(today.stock_loss) + paisa(today.cash_difference));
  const loss = today.net_profit.startsWith("-");
  const term = "px-4 py-3 lg:px-6 lg:py-5";
  const sign = "num w-4 text-xl text-ink-3 lg:absolute lg:top-1/2 lg:-left-3.5 lg:w-7 lg:-translate-y-1/2 lg:rounded-full lg:border lg:border-line lg:bg-sheet lg:text-center lg:text-lg";
  const row = (label: string, value: string, operator?: string, note?: string) => (
    <div className={clsx(term, "relative flex items-baseline gap-2 lg:block lg:border-l lg:border-line lg:first:border-0")}>
      <span aria-hidden className={clsx(sign, !operator && "lg:hidden")}>{operator}</span>
      <dt className="flex-1 text-ink-2">{label}{note && <span className="text-ink-3"> ({note})</span>}</dt>
      <dd className="num text-xl font-semibold lg:mt-1 lg:text-2xl">{money(value)}</dd>
    </div>
  );
  return (
    <dl className="divide-y divide-line panel lg:grid lg:grid-cols-[1fr_1fr_1fr_1.35fr] lg:divide-y-0 lg:pl-2">
      {row(t("home.sales"), today.net_sales, undefined, t(vat ? "home.sales_count.vat" : "home.sales_count", { count: salesCount }))}
      {row(t("home.cost"), today.cost_of_goods, "−")}
      {row(t("home.expenses"), costs, "−")}
      <div className={clsx(term, "relative flex items-baseline gap-2 lg:block", loss ? "bg-khata-soft" : "bg-green-soft")}>
        <span aria-hidden className="num w-4 text-xl lg:hidden">=</span>
        <dt className="flex-1 font-medium">{t(loss ? "home.net.loss" : "home.net")}</dt>
        <dd className={clsx("num text-3xl leading-tight font-bold lg:mt-0.5 lg:text-4xl", loss ? "text-khata" : "text-green-deep")}>{money(today.net_profit.replace("-", ""))}</dd>
      </div>
    </dl>
  );
}

function SetupSteps() {
  const { t } = useI18n();
  const { can } = useSession();
  const shop = useQuery({ queryKey: ["shop"], queryFn: () => api<{ data: { setup: Record<"product" | "customer" | "sale", boolean> } }>("GET", "shop").then((r) => r.data), enabled: can("manage_shop") });
  if (!shop.data || Object.values(shop.data.setup).every(Boolean)) return null;
  const steps = [
    { done: shop.data.setup.product, label: t("home.step.product"), href: "/products?add=1" },
    { done: shop.data.setup.customer, label: t("home.step.customer"), href: "/customers" },
    { done: shop.data.setup.sale, label: t("home.step.sale"), href: "/pos" },
  ];
  const next = steps.findIndex((step) => !step.done);
  return (
    <section className="px-4 pb-6 lg:px-8">
      <h2 className="mb-2 text-lg font-semibold">{t("home.start")}</h2>
      <ol className="max-w-xl border-y border-line-strong">
        {steps.map((step, index) => (
          <li key={step.href} className="border-b border-line last:border-0">
            {step.done
              ? <span className="flex min-h-12 items-center gap-3 text-ink-3"><Check size={18} className="text-green" aria-hidden /><span className="line-through">{step.label}</span></span>
              : <Link href={step.href} className={clsx("flex min-h-12 items-center justify-between gap-3 hover:bg-sunk", index === next && "font-semibold text-brand-ink")}><span className="pl-[1.875rem]">{step.label}</span><ChevronRight size={18} aria-hidden /></Link>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Section({ title, href, children }: { title: string; href?: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="pt-7">
      <div className="flex items-baseline justify-between px-4 pb-2 lg:px-8 xl:[aside_&]:px-0">
        <h2 className="text-lg font-semibold">{title}</h2>
        {href && <Link href={href} className="py-1 text-brand-ink underline underline-offset-4">{t("home.view_all")}</Link>}
      </div>
      <div className="panel xl:[aside_&]:mx-0">{children}</div>
    </section>
  );
}

function Line({ label, value, href, tone }: { label: string; value: string; href?: string; tone?: "khata" }) {
  const { money } = useI18n();
  return (
    <div className="flex min-h-12 items-center justify-between gap-4">
      <dt>{href ? <Link href={href} className="underline decoration-line-strong underline-offset-4 hover:decoration-ink">{label}</Link> : label}</dt>
      <dd className={clsx("num font-semibold", tone === "khata" && !isZero(value) && "text-khata")}>{money(value)}</dd>
    </div>
  );
}

function RecentSales({ rows }: { rows: NonNullable<Dashboard["recent"]> }) {
  const { t, money, time, products } = useI18n();
  return (
    <ul className="divide-y divide-line">
      {rows.map((sale) => (
        <li key={sale.id}>
          <Link href={`/sales/view?id=${sale.id}`} className="flex min-h-14 items-center gap-4 px-4 py-2 hover:bg-sunk lg:px-6">
            <span className="min-w-0 flex-1 truncate font-medium">{sale.customer ?? products(sale.products)}</span>
            {sale.status === "reversed" ? <Tag>{t("receipt.cancelled")}</Tag> : !isZero(sale.due) && <Tag tone="khata">{t("receipt.due")} {money(sale.due)}</Tag>}
            <span className="num hidden text-ink-2 sm:block">{time(sale.occurred_at)}</span>
            <span className={clsx("num w-24 text-right font-semibold", sale.status === "reversed" && "text-ink-3 line-through")}>{money(sale.total)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function TopProducts({ rows }: { rows: TopProduct[] }) {
  const { money, quantity, unit } = useI18n();
  return (
    <ol className="divide-y divide-line px-4 lg:px-6">
      {rows.map((row) => (
        <li key={row.variant_id + row.unit} className="flex min-h-12 items-center justify-between gap-4 py-1.5">
          <span className="min-w-0"><span className="block truncate">{row.name}</span><span className="text-sm text-ink-2">{quantity(row.quantity)} {unit(row.unit)}</span></span>
          <span className="num font-semibold">{money(row.amount)}</span>
        </li>
      ))}
    </ol>
  );
}
