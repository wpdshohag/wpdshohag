"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ScopeChoice, type Scope } from "@/components/branches";
import { DailyChart } from "@/components/daily-chart";
import { buttonClass, Choice, Loading, LoadError, PageHead, TextField } from "@/components/ui";
import { api, type Daily, type Flow, type ProfitLoss, type TopProduct } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { isZero } from "@/lib/money";
import { useShopDetails } from "@/lib/session";
import type { StringKey } from "@/lib/strings";

type Period = "today" | "week" | "month" | "last_month" | "custom";
type Report = { summary: ProfitLoss; expenses: { category: string; amount: string }[]; money_flow: Flow[]; top_products: TopProduct[]; daily: Daily[] };

const dhakaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
const shift = (date: string, change: (d: Date) => void) => { const d = new Date(`${date}T00:00:00Z`); change(d); return d.toISOString().slice(0, 10); };
function rangeFor(period: Exclude<Period, "custom">) {
  const today = dhakaToday();
  const first = `${today.slice(0, 7)}-01`;
  if (period === "today") return { from: today, to: today };
  if (period === "week") return { from: shift(today, (d) => d.setUTCDate(d.getUTCDate() - 6)), to: today };
  if (period === "month") return { from: first, to: today };
  return { from: shift(first, (d) => d.setUTCMonth(d.getUTCMonth() - 1)), to: shift(first, (d) => d.setUTCDate(0)) };
}

type Staff = { user_id: string; name: string; sales: number; total: string; due: string; discount: string; returned: string };

export default function ReportsPage() {
  const { t, money, quantity, unit, count, month } = useI18n();
  const [period, setPeriod] = useState<Period>("month");
  const [scope, setScope] = useState<Scope>("here");
  const [custom, setCustom] = useState(() => rangeFor("month"));
  const range = period === "custom" ? custom : rangeFor(period);
  const valid = !!range.from && !!range.to && range.from <= range.to;
  const report = useQuery({
    queryKey: ["report", range.from, range.to, scope], enabled: valid, placeholderData: (previous) => previous,
    queryFn: () => api<{ data: Report }>("GET", `reports/profit-loss?from=${range.from}&to=${range.to}&branches=${scope}`).then((r) => r.data),
  });
  const staff = useQuery({
    queryKey: ["report", "staff", range.from, range.to, scope], enabled: valid, placeholderData: (previous) => previous,
    queryFn: () => api<{ data: Staff[] }>("GET", `reports/employees?from=${range.from}&to=${range.to}&branches=${scope}`).then((r) => r.data),
  });
  const vat = useQuery({
    queryKey: ["report", "vat", range.from, range.to], enabled: valid, placeholderData: (previous) => previous,
    queryFn: () => api<{ data: { owed: string; months: { month: string; collected: string; returned: string; credited: string; paid: string }[] } }>("GET", `reports/vat?from=${range.from}&to=${range.to}`).then((r) => r.data),
  });
  const shop = useShopDetails();
  const s = report.data?.summary;
  const line = (label: StringKey, value: string, kind: "plain" | "minus" | "sum" = "plain") => (
    <div className={clsx("flex items-baseline justify-between gap-4 px-4 py-2.5 lg:px-6", kind === "sum" ? "border-y border-line-strong text-lg font-semibold" : "text-ink-2")}>
      <dt>{t(label)}</dt><dd className={clsx("num", kind !== "sum" && "text-ink")}>{kind === "minus" && !isZero(value) ? "− " : ""}{money(kind === "minus" ? value.replace("-", "") : value)}</dd>
    </div>
  );
  const loss = s?.net_profit.startsWith("-");

  return (
    <>
      <PageHead title={t("nav.reports")}>{shop.data?.vat_rate != null && <Link href="/vat" className={buttonClass()}>{t("mushak.title")}</Link>}</PageHead>
      <div className="space-y-3 px-4 pb-5 lg:px-8">
        <ScopeChoice value={scope} onChange={setScope} />
        <Choice<Period> hideLabel label={t("common.date")} value={period} onChange={(p) => { if (p === "custom" && period !== "custom") setCustom(rangeFor(period)); setPeriod(p); }}
          options={(["today", "week", "month", "last_month", "custom"] as const).map((value) => ({ value, label: t(`report.${value}`) }))} />
        {period === "custom" && (
          <div className="grid max-w-sm grid-cols-2 gap-3">
            <TextField type="date" label={t("report.from")} value={custom.from} max={custom.to} onChange={(from) => setCustom({ ...custom, from })} />
            <TextField type="date" label={t("report.to")} value={custom.to} min={custom.from} onChange={(to) => setCustom({ ...custom, to })} />
          </div>
        )}
      </div>
      {report.error ? <LoadError error={report.error} retry={() => report.refetch()} /> : !report.data || !s ? <Loading /> : (
        <div className="lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:px-8">
          <section>
            <dl className="panel lg:mx-0">
              {line("report.sales", s.sales)}
              {line("report.discounts", s.discounts, "minus")}
              {!isZero(s.returns) && line("report.returns", s.returns, "minus")}
              {line("report.net_sales", s.net_sales, "sum")}
              {line("report.cost", s.cost_of_goods, "minus")}
              {line("report.gross", s.gross_profit, "sum")}
              {line("report.expenses", s.expenses, "minus")}
              {!isZero(s.stock_loss) && line("report.stock_loss", s.stock_loss, s.stock_loss.startsWith("-") ? "plain" : "minus")}
              {!isZero(s.cash_difference) && line("report.cash_difference", s.cash_difference, s.cash_difference.startsWith("-") ? "plain" : "minus")}
              <div className={clsx("flex items-baseline justify-between gap-4 border-t-4 border-double border-ink-2 px-4 py-4 lg:px-6", loss ? "text-khata" : "text-green-deep")}>
                <dt className="text-lg font-semibold">{t(loss ? "report.net.loss" : "report.net")}</dt>
                <dd className="num text-3xl leading-none font-bold">{money(s.net_profit.replace("-", ""))}</dd>
              </div>
            </dl>
            {!isZero(s.uncosted_sales) && !s.uncosted_sales.startsWith("-") && <p className="max-w-prose px-4 pt-3 font-medium text-amber lg:px-0">{t("report.uncosted", { amount: money(s.uncosted_sales) })}</p>}
            <p className="max-w-prose px-4 pt-3 text-ink-2 lg:px-0">{t("report.explain")}</p>
          </section>
          <div className="space-y-4 pt-6 lg:space-y-6 lg:pt-0">
            {report.data.daily.length > 1 && report.data.daily.length <= 62 && <div className={box}><DailyChart days={report.data.daily} title={t("report.daily")} /></div>}
            {report.data.money_flow.some((f) => !isZero(f.received) || !isZero(f.paid)) && (
              <Table title={t("report.flow")} head={["", t("report.in"), t("report.out")]}
                rows={report.data.money_flow.filter((f) => !isZero(f.received) || !isZero(f.paid)).map((f) => [t(`method.${f.method}` as StringKey), money(f.received), money(f.paid)])} />
            )}
            {report.data.expenses.length > 0 && <Table title={t("report.by_expense")} head={["", t("common.amount")]} rows={report.data.expenses.map((e) => [t(`expense.${e.category}` as StringKey), money(e.amount)])} />}
            {report.data.top_products.length > 0 && <Table title={t("report.top")} head={["", t("purchase.quantity"), t("common.amount")]} rows={report.data.top_products.map((p) => [p.name, `${quantity(p.quantity)} ${unit(p.unit)}`, money(p.amount)])} />}
            {!!vat.data?.months.length && (
              <div className={box}>
                <Table bare title={t("vat.title")} head={[t("vat.month"), t("vat.collected"), t("vat.returned"), t("vat.credited"), t("vat.paid")]} rows={vat.data.months.map((m) => [month(m.month), money(m.collected), money(m.returned), money(m.credited), money(m.paid)])} />
                <p className="flex justify-between border-t border-line-strong py-2 font-semibold"><span>{t("vat.owed")}</span><span className="num">{money(vat.data.owed)}</span></p>
              </div>
            )}
            {!!staff.data?.length && <Table title={t("report.staff")} head={["", t("report.staff.count"), t("receipt.due"), t("common.amount")]} rows={staff.data.map((p) => [p.name, count(p.sales), money(p.due), money(p.total)])} />}
          </div>
        </div>
      )}
    </>
  );
}

const box = "panel px-4 pt-4 pb-3 lg:mx-0 lg:px-6";

function Table({ title, head, rows, bare }: { title: string; head: string[]; rows: ReactNode[][]; bare?: boolean }) {
  const table = (
    <table className="w-full">
      <caption className="pb-1 text-left text-lg font-semibold">{title}</caption>
      <thead className="border-b border-line-strong text-sm text-ink-2"><tr>{head.map((h, i) => <th key={i} className={clsx("py-1 font-medium", i ? "text-right" : "text-left")}>{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-line">{rows.map((row, r) => <tr key={r}>{row.map((cell, i) => <td key={i} className={clsx("py-2", i ? "num text-right" : "pr-3")}>{cell}</td>)}</tr>)}</tbody>
    </table>
  );
  return bare ? table : <div className={box}>{table}</div>;
}
