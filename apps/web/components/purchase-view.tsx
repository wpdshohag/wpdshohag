"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { isZero } from "@/lib/money";
import { Loading, LoadError, PageHead } from "./ui";

type Purchase = {
  number: string; reference: string | null; subtotal: string; discount: string; total: string; paid: string; due: string; occurred_at: string;
  supplier: { id: string; name: string } | null; items: { id: string; name: string; unit: string; quantity: string; unit_cost: string; line_total: string }[];
};

export function PurchaseView() {
  const id = useSearchParams().get("id") ?? "";
  const { t, money, quantity, unit, day } = useI18n();
  const view = useQuery({ queryKey: ["purchase", id], queryFn: () => api<{ data: Purchase }>("GET", `purchases/${id}`).then((r) => r.data) });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const p = view.data;
  const total = (label: string, value: string, strong = false) => <div className={`flex justify-between py-1.5 ${strong ? "text-xl font-bold" : ""}`}><dt>{label}</dt><dd className="num">{money(value)}</dd></div>;
  return (
    <>
      <PageHead title={`${t("entry.purchase")} ${p.number}`} />
      <p className="px-4 pb-4 text-lg lg:px-8">
        {p.supplier ? <Link className="font-medium text-green underline underline-offset-4" href={`/suppliers/view?id=${p.supplier.id}`}>{p.supplier.name}</Link> : t("purchase.supplier.none")}
        <span className="num text-ink-2">, {day(p.occurred_at)}{p.reference && `, ${p.reference}`}</span>
      </p>
      <ul className="divide-y divide-line border-y border-line bg-sheet">
        {p.items.map((item) => (
          <li key={item.id} className="flex items-baseline justify-between gap-4 px-4 py-3 lg:px-8">
            <span><span className="block font-medium">{item.name}</span><span className="num text-ink-2">{quantity(item.quantity)} {unit(item.unit)} × {money(item.unit_cost)}</span></span>
            <span className="num font-semibold">{money(item.line_total)}</span>
          </li>
        ))}
      </ul>
      <dl className="ml-auto max-w-sm px-4 py-4 lg:px-8">
        {!isZero(p.discount) && total(t("receipt.subtotal"), p.subtotal)}
        {!isZero(p.discount) && total(t("pos.discount"), `-${p.discount}`)}
        {total(t("common.total"), p.total, true)}
        {total(t("supplier.credit"), p.paid)}
        {!isZero(p.due) && total(t("receipt.due"), p.due)}
      </dl>
    </>
  );
}
