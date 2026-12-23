"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, ApiError, type Sale } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fromPaisa, isZero, paisa, sumQuantity } from "@/lib/money";
import { useQueue } from "@/lib/offline/hooks";
import { queuedSale } from "@/lib/offline/store";
import { useSave, useSession } from "@/lib/session";
import type { StringKey } from "@/lib/strings";
import { useToast } from "./providers";
import { ReturnForm } from "./return-form";
import { Button, buttonClass, ErrorNote, Loading, LoadError, PageHead, ReasonDialog, Tag } from "./ui";

/** A sale still on this device is read from its queue. Once sent, the server's record is shown. */
async function loadSale(id: string): Promise<Sale> {
  if (id.startsWith("local:")) {
    const queued = await queuedSale(id.slice(6));
    if (!queued) throw new ApiError(404, "not_found", "");
    return queued.serverId ? loadSale(queued.serverId).catch(() => queued.view) : queued.view;
  }
  return (await api<{ data: Sale }>("GET", `sales/${id}`)).data;
}

export function Receipt() {
  const id = useSearchParams().get("id") ?? "";
  const { t, money, quantity, unit, day, fullDay, time, flagText } = useI18n();
  const queue = useQueue();
  const [returning, setReturning] = useState(false);
  const { can } = useSession();
  const toast = useToast();
  const [cancelling, setCancelling] = useState(false);
  const view = useQuery({ queryKey: ["sale", id, queue.length], queryFn: () => loadSale(id) });
  const review = useSave(() => api("POST", `sales/${id}/review`));
  const reverse = useSave((reason: string) => api("POST", `sales/${id}/reverse`, { reason }), { onSuccess: () => { setCancelling(false); toast(t("sales.reversed.done")); } });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const sale = view.data;
  const discount = fromPaisa(paisa(sale.item_discount) + paisa(sale.invoice_discount));
  const row = "flex justify-between gap-4";
  const local = sale.id.startsWith("local:");
  const message = t("receipt.message", {
    shop: sale.shop.name, number: local ? "" : sale.number, total: money(sale.total), paid: money(sale.paid), due: money(sale.due),
    items: sale.items.map((item) => `${item.name} ${quantity(item.quantity)} ${unit(item.unit)}: ${money(item.line_total)}`).join("\n"),
  });

  return (
    <>
      <div className="no-print">
        <PageHead title={`${t("receipt.number")} ${sale.number}`}>
          <div className="flex flex-wrap gap-2">
            {!local && sale.status === "posted" && can("reverse_sale") && sale.items.some((item) => !isZero(sumQuantity(item.quantity, `-${item.returned}`))) && <Button onClick={() => setReturning(true)}>{t("return.start")}</Button>}
            {!local && sale.status === "posted" && can("reverse_sale") && sale.returns.length === 0 && <Button className="text-khata" onClick={() => setCancelling(true)}>{t("sales.reverse")}</Button>}
            {sale.customer_phone && <a className={buttonClass()} href={`https://wa.me/88${sale.customer_phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">{t("receipt.whatsapp")}</a>}
            <Button look="primary" onClick={() => window.print()}>{t("receipt.print")}</Button>
          </div>
        </PageHead>
        {local && <p className="mx-4 mb-4 max-w-sm text-ink-2 lg:mx-8"><Tag tone="amber">{t("offline.pending")}</Tag> {t("offline.number.hint")}</p>}
        {sale.synced_at && sale.flags.length === 0 && <p className="mx-4 mb-4 lg:mx-8"><Tag>{t("offline.tag")}</Tag></p>}
        {sale.flags.length > 0 && (
          <section className="mb-5 border-y border-line bg-amber-soft px-4 py-3 lg:px-8">
            <h2 className="font-semibold">{t("flag.title")}</h2>
            <ul className="my-2 max-w-prose list-disc space-y-1 pl-5">{sale.flags.map((flag, index) => <li key={index}>{flagText(flag)}</li>)}</ul>
            {sale.reviewed_at ? <p className="text-ink-2">{t("flag.reviewed")}, {day(sale.reviewed_at)}</p> : <Button busy={review.isPending} onClick={() => review.mutate()}>{t("flag.review")}</Button>}
            <ErrorNote error={review.error} />
          </section>
        )}
      </div>
      <article className="receipt mx-4 max-w-sm border border-line-strong bg-white px-5 py-6 text-[#14201a] lg:mx-8">
        <header className="text-center">
          <h2 className="text-xl font-bold">{sale.shop.name}</h2>
          {sale.shop.address && <p className="leading-snug">{sale.shop.address}</p>}
          {sale.shop.phone && <p className="num">{sale.shop.phone}</p>}
          {sale.shop.vat_number && <p className="num">BIN: {sale.shop.vat_number}</p>}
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
              {item.serials.length > 0 && <p className="text-sm break-words">{t("serial.numbers")}: {item.serials.join(", ")}</p>}
              {item.warranty_until && <p className="text-sm">{t("warranty.until", { date: fullDay(item.warranty_until) })}</p>}
            </li>
          ))}
        </ul>
        <dl className="space-y-0.5 border-t border-dashed border-current/40 pt-2">
          {!isZero(discount) && <><div className={row}><dt>{t("receipt.subtotal")}</dt><dd className="num">{money(sale.subtotal)}</dd></div>
            <div className={row}><dt>{t("pos.discount")}</dt><dd className="num">−{money(discount)}</dd></div></>}
          <div className={`${row} text-xl font-bold`}><dt>{t("common.total")}</dt><dd className="num">{money(sale.total)}</dd></div>
          {!!sale.vat && !isZero(sale.vat) && <div className={row}><dt>{t("vat.included")}</dt><dd className="num">{money(sale.vat)}</dd></div>}
          {sale.payments.map((p, index) => <div key={index} className={row}><dt>{t(`method.${p.method}` as StringKey)}{p.reference && <span className="text-sm"> ({p.reference})</span>}</dt><dd className="num">{money(p.amount)}</dd></div>)}
          {!isZero(sale.due) && <div className={`${row} font-bold`}><dt>{t("receipt.due")}</dt><dd className="num">{money(sale.due)}</dd></div>}
          {!isZero(sale.change) && <div className={row}><dt>{t("pos.change")}</dt><dd className="num">{money(sale.change)}</dd></div>}
          {sale.returns.map((back) => <div key={back.id} className={row}><dt>{t("return.on_receipt")} {back.number}, {day(back.occurred_at)}</dt><dd className="num">−{money(back.total)}</dd></div>)}
        </dl>
        {sale.instalments.length > 0 && (
          <section className="mt-3 border-t border-dashed border-current/40 pt-2 text-sm">
            <h3 className="font-semibold">{t("plan.on_receipt")}</h3>
            {sale.instalments.map((part) => <p key={part.position} className={`${row} num`}><span>{fullDay(part.due_on)}{!isZero(part.paid) && `, ${paisa(part.paid) >= paisa(part.amount) ? t("plan.paid") : t("plan.partly", { amount: money(part.paid) })}`}</span><span>{money(part.amount)}</span></p>)}
          </section>
        )}
        <p className="mt-4 text-center text-sm">{t("receipt.thanks")}</p>
      </article>
      {returning && <ReturnForm sale={sale} onClose={() => setReturning(false)} />}
      {cancelling && <ReasonDialog title={t("sales.reverse")} body={t("sales.reverse.body")} label={t("sales.reverse.reason")} action={t("sales.reverse")}
        busy={reverse.isPending} error={reverse.error} onClose={() => setCancelling(false)} onConfirm={(reason) => reverse.mutate(reason)} />}
    </>
  );
}
