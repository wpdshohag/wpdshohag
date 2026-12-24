"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { PaymentForm } from "@/components/party";
import { Button, Empty, LoadError, Loading, PageHead, Pager } from "@/components/ui";
import { api, type Page, type Plan } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa } from "@/lib/money";

export default function InstalmentsPage() {
  const { t, money, fullDay } = useI18n();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Plan | null>(null);
  const list = useQuery({ queryKey: ["instalments", "all", page], queryFn: () => api<Page<Plan>>("GET", `instalments?page=${page}`), placeholderData: (previous) => previous });
  return (
    <>
      <PageHead title={t("plan.title")} />
      {list.error ? <LoadError error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : list.data.data.length === 0 ? <Empty title={t("plan.empty")} hint={t("plan.empty.hint")} /> : (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {list.data.data.map((plan) => (
            <li key={plan.sale_id} className="px-4 py-4 lg:px-8">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                <div className="min-w-0 flex-1">
                  <Link href={`/customers/view?id=${plan.customer_id}`} className="text-lg leading-snug font-medium underline decoration-line-strong underline-offset-4">{plan.customer}</Link>
                  {!isZero(plan.overdue) && <p className="font-medium text-khata">{t("plan.overdue", { amount: money(plan.overdue) })}</p>}
                  {plan.next && isZero(plan.overdue) && <p className="text-ink-2">{t("plan.next", { date: fullDay(plan.next.due_on), amount: money(fromPaisa(paisa(plan.next.amount) - paisa(plan.next.paid))) })}</p>}
                </div>
                <p className="text-right"><span className="block text-sm text-ink-2">{t("plan.remaining")}</span><span className="num text-xl font-semibold text-khata">{money(plan.remaining)}</span></p>
                <Button look="primary" onClick={() => setOpen(plan)}>{t("plan.collect")}</Button>
              </div>
              <details className="mt-1">
                <summary className="min-h-9 py-1 text-brand-ink">{t("receipt.number")} {plan.number}</summary>
                <ol className="max-w-lg divide-y divide-line">
                  {plan.schedule.map((part) => {
                    const settled = paisa(part.paid) >= paisa(part.amount);
                    return <li key={part.position} className={clsx("num flex justify-between gap-4 py-1.5", settled && "text-ink-3")}><span>{t("plan.part", { number: part.position })}, {fullDay(part.due_on)}{!isZero(part.paid) && `, ${settled ? t("plan.paid") : t("plan.partly", { amount: money(part.paid) })}`}</span><span className={clsx(settled && "line-through")}>{money(part.amount)}</span></li>;
                  })}
                </ol>
                <Link href={`/sales/view?id=${plan.sale_id}`} className="inline-flex min-h-10 items-center text-brand-ink underline underline-offset-4">{t("pos.receipt")}</Link>
              </details>
            </li>
          ))}
        </ul>
      )}
      {list.data && <Pager {...list.data.meta} onChange={setPage} />}
      {open && <PaymentForm kind="customer" party={{ id: open.customer_id, balance: open.remaining }} planId={open.sale_id} onClose={() => setOpen(null)} />}
    </>
  );
}
