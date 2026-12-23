"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useState } from "react";
import { ScopeChoice, type Scope } from "@/components/branches";
import { buttonClass, Choice, Empty, Loading, LoadError, PageHead, Pager, SearchBox, Tag } from "@/components/ui";
import { api, type Page, type SaleRow } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { isZero } from "@/lib/money";
import { useSession } from "@/lib/session";

type Status = "all" | "due" | "returned" | "reversed" | "review";

const dhakaDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" });
/** Rows arrive newest first, so one pass is enough. */
function byDay(rows: SaleRow[]) {
  const days: { date: string; rows: SaleRow[] }[] = [];
  for (const row of rows) {
    const date = dhakaDate.format(new Date(row.occurred_at));
    if (days.at(-1)?.date === date) days.at(-1)!.rows.push(row);
    else days.push({ date, rows: [row] });
  }
  return days;
}

export default function SalesPage() {
  return <Suspense fallback={<Loading />}><Sales /></Suspense>;
}

function Sales() {
  const params = useSearchParams();
  const { can } = useSession();
  const { t, money, longDay, time, products } = useI18n();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>(params.get("status") === "review" ? "review" : "all");
  const [scope, setScope] = useState<Scope>("here");
  const [page, setPage] = useState(1);
  const query = useDeferredValue(search.trim());
  const list = useQuery({
    queryKey: ["sales", query, status, scope, page],
    queryFn: () => api<Page<SaleRow>>("GET", `sales?${new URLSearchParams({ search: query, status: status === "all" ? "" : status, page: String(page), branches: scope })}`),
    placeholderData: (previous) => previous,
  });
  const blank = list.data?.meta.total === 0 && !query && status === "all";

  return (
    <>
      <PageHead title={t("nav.sales")} />
      <nav aria-label={t("nav.sales")} className="flex flex-wrap gap-x-6 px-4 pb-3 lg:px-8">
        <Link href="/quotes" className="flex min-h-10 items-center text-green underline underline-offset-4">{t("quote.title")}</Link>
        {can("collect_due") && <Link href="/deliveries" className="flex min-h-10 items-center text-green underline underline-offset-4">{t("delivery.title")}</Link>}
      </nav>
      <div className="px-4 pb-3 empty:hidden lg:px-8"><ScopeChoice value={scope} onChange={(next) => { setScope(next); setPage(1); }} /></div>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : blank ? (
        <Empty title={t("sales.empty")} hint={t("sales.empty.hint")}><Link href="/pos" className={buttonClass("primary")}>{t("nav.pos")}</Link></Empty>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 px-4 pb-4 lg:px-8">
            <SearchBox value={search} placeholder={t("sales.search")} onChange={(v) => { setSearch(v); setPage(1); }} />
            <Choice<Status> hideLabel label={t("common.show")} value={status} onChange={(v) => { setStatus(v); setPage(1); }}
              options={[{ value: "all", label: t("common.all") }, { value: "due", label: t("sales.due") }, { value: "returned", label: t("sales.returned") }, { value: "reversed", label: t("sales.reversed") }, ...(can("reverse_sale") ? [{ value: "review" as const, label: t("sales.review") }] : [])]} />
          </div>
          {list.data.data.length === 0 ? <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} /> : (
            byDay(list.data.data).map(({ date, rows }) => (
              <section key={date} className="pb-5">
                <h2 className="px-4 pb-1.5 font-medium text-ink-2 lg:px-8">{longDay(date)}</h2>
                <ul className="divide-y divide-line border-y border-line bg-sheet">
                  {rows.map((sale) => (
                    <li key={sale.id}>
                      <Link href={`/sales/view?id=${sale.id}`} className="flex min-h-16 items-center gap-4 px-4 py-2 hover:bg-sunk lg:px-8">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-lg leading-snug font-medium">{sale.customer?.name ?? products(sale.products)}</span>
                          <span className="num block truncate text-sm text-ink-2">{sale.number}, {time(sale.occurred_at)}{sale.branch && `, ${sale.branch.name}`}{sale.customer && `, ${products(sale.products)}`}</span>
                        </span>
                        <span className="flex shrink-0 flex-col-reverse items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
                        {sale.status === "reversed" ? <Tag>{t("receipt.cancelled")}</Tag> : !isZero(sale.due) && <Tag tone="khata">{t("receipt.due")} {money(sale.due)}</Tag>}
                        <span className={clsx("num text-right text-lg font-semibold sm:w-24", sale.status === "reversed" && "text-ink-3 line-through")}>{money(sale.total)}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
          <Pager {...list.data.meta} onChange={setPage} />
        </>
      )}
    </>
  );
}
