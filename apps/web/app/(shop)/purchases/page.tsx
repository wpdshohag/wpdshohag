"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { buttonClass, Empty, Loading, LoadError, PageHead, Pager, SearchBox, Tag } from "@/components/ui";
import { api, type Page } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { isZero } from "@/lib/money";

type Row = { id: string; number: string; reference: string | null; total: string; due: string; occurred_at: string; supplier: { id: string; name: string } | null };

export default function PurchasesPage() {
  const { t, money, day } = useI18n();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const query = useDeferredValue(search.trim());
  const list = useQuery({ queryKey: ["purchases", query, page], queryFn: () => api<Page<Row>>("GET", `purchases?${new URLSearchParams({ search: query, page: String(page) })}`), placeholderData: (previous) => previous });
  const blank = list.data?.meta.total === 0 && !query;
  const add = <Link href="/purchases/new" className={buttonClass("primary")}>{t("purchase.new")}</Link>;

  return (
    <>
      <PageHead title={t("nav.purchases")}>{!blank && add}</PageHead>
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : blank ? <Empty title={t("purchase.empty")} hint={t("purchase.empty.hint")}>{add}</Empty> : (
        <>
          <div className="px-4 pb-4 lg:px-8"><SearchBox value={search} placeholder={t("purchase.search")} onChange={(v) => { setSearch(v); setPage(1); }} /></div>
          {list.data.data.length === 0 ? <Empty title={t("common.nothing")} hint={t("common.nothing.hint")} /> : (
            <ul className="divide-y divide-line border-y border-line bg-sheet">
              {list.data.data.map((row) => (
                <li key={row.id}>
                  <Link href={`/purchases/view?id=${row.id}`} className="flex min-h-16 items-center gap-4 px-4 py-2 hover:bg-sunk lg:px-8">
                    <span className="min-w-0 flex-1"><span className="block truncate text-lg leading-snug font-medium">{row.supplier?.name ?? t("purchase.supplier.none")}</span><span className="num text-sm text-ink-2">{row.number}, {day(row.occurred_at)}</span></span>
                    <span className="flex shrink-0 flex-col-reverse items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
                      {!isZero(row.due) && <Tag tone="khata">{t("receipt.due")} {money(row.due)}</Tag>}
                      <span className="num text-right text-lg font-semibold sm:w-24">{money(row.total)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Pager {...list.data.meta} onChange={setPage} />
        </>
      )}
    </>
  );
}
