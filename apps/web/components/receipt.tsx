"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, type Sale } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa } from "@/lib/money";
import { useSave, useSession } from "@/lib/session";
import type { StringKey } from "@/lib/strings";
import { useToast } from "./providers";
import { Button, Loading, LoadError, PageHead, ReasonDialog } from "./ui";

export function Receipt() {
  const id = useSearchParams().get("id") ?? "";
  const { t, money, quantity, unit, day, time } = useI18n();
  const { can } = useSession();
  const toast = useToast();
  const [cancelling, setCancelling] = useState(false);
  const view = useQuery({ queryKey: ["sale", id], queryFn: () => api<{ data: Sale }>("GET", `sales/${id}`).then((r) => r.data) });
  const reverse = useSave((reason: string) => api("POST", `sales/${id}/reverse`, { reason }), { onSuccess: () => { setCancelling(false); toast(t("sales.reversed.done")); } });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const sale = view.data;
  const discount = fromPaisa(paisa(sale.item_discount) + paisa(sale.invoice_discount));
  const row = "flex justify-between gap-4";

  return (
    <>
      <div className="no-print">
        <PageHead title={`${t("receipt.number")} ${sale.number}`}>
          <div className="flex flex-wrap gap-2">
            {sale.status === "posted" && can("reverse_sale") && <Button className="text-khata" onClick={() => setCancelling(true)}>{t("sales.reverse")}</Button>}
            <Button look="primary" onClick={() => window.print()}>{t("receipt.print")}</Button>
          </div>
        </PageHead>
      </div>
      <article className="receipt mx-4 max-w-sm border border-line-strong bg-white px-5 py-6 text-[#14201a] lg:mx-8">
        <header className="text-center">
          <h2 className="text-xl font-bold">{sale.shop.name}</h2>
          {sale.shop.address && <p className="leading-snug">{sale.shop.address}</p>}
          {sale.shop.phone && <p className="num">{sale.shop.phone}</p>}
        </header>
        {sale.status === "reversed" && <p className="mt-3 border-2 border-current py-1 text-center font-bold">{t("receipt.cancelled")}</p>}
        <div className="mt-4 border-y border-dashed border-current/40 py-2 text-sm">
          <p className={row}><span>{sale.number}</span><span className="num">{day(sale.occurred_at)}, {time(sale.occurred_at)}</span></p>
          <p className={row}><span>{t("pos.customer")}</span><span>{sale.customer?.name ?? t("common.walkin")}</span></p>
          <p className={row}><span>{t("receipt.served")}</span><span>{sale.cashier}</span></p>
        </div>
        <ul className="py-2">
          {sale.items.map((item) => (
            <li key={item.id} className="py-1">
              <p className="leading-snug font-medium">{item.name}</p>
              <p className={`${row} num`}><span>{quantity(item.quantity)} {unit(item.unit)} × {money(item.unit_price)}</span><span>{money(item.line_total)}</span></p>
            </li>
          ))}
        </ul>
        <dl className="space-y-0.5 border-t border-dashed border-current/40 pt-2">
          {!isZero(discount) && <><div className={row}><dt>{t("receipt.subtotal")}</dt><dd className="num">{money(sale.subtotal)}</dd></div>
            <div className={row}><dt>{t("pos.discount")}</dt><dd className="num">−{money(discount)}</dd></div></>}
          <div className={`${row} text-xl font-bold`}><dt>{t("common.total")}</dt><dd className="num">{money(sale.total)}</dd></div>
          {sale.payments.map((p, index) => <div key={index} className={row}><dt>{t(`method.${p.method}` as StringKey)}{p.reference && <span className="text-sm"> ({p.reference})</span>}</dt><dd className="num">{money(p.amount)}</dd></div>)}
          {!isZero(sale.due) && <div className={`${row} font-bold`}><dt>{t("receipt.due")}</dt><dd className="num">{money(sale.due)}</dd></div>}
          {!isZero(sale.change) && <div className={row}><dt>{t("pos.change")}</dt><dd className="num">{money(sale.change)}</dd></div>}
        </dl>
        <p className="mt-4 text-center text-sm">{t("receipt.thanks")}</p>
      </article>
      {cancelling && <ReasonDialog title={t("sales.reverse")} body={t("sales.reverse.body")} label={t("sales.reverse.reason")} action={t("sales.reverse")}
        busy={reverse.isPending} error={reverse.error} onClose={() => setCancelling(false)} onConfirm={(reason) => reverse.mutate(reason)} />}
    </>
  );
}
