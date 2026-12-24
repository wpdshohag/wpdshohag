"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, type Method } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { compareQuantity, fromPaisa, isZero, landedShare, parseNumber, sumQuantity } from "@/lib/money";
import { newClientId, useSave, useSession } from "@/lib/session";
import { useToast } from "./providers";
import { SerialPick } from "./serials";
import { Button, Choice, Dialog, ErrorNote, Loading, LoadError, NumberField, PageHead, TextField, useMethodOptions } from "./ui";

type PurchaseItem = {
  id: string; name: string; unit: string; quantity: string; unit_cost: string; line_total: string;
  batch_no: string | null; expires_on: string | null; serials: string[]; returned: string; landed_value: string; returned_value: string;
};
type Purchase = {
  id: string;
  number: string; reference: string | null; subtotal: string; discount: string; total: string; paid: string; due: string; occurred_at: string;
  vat: string; vat_credit: string; vat_invoice_number: string | null; vat_invoice_date: string | null;
  supplier: { id: string; name: string } | null; items: PurchaseItem[];
  returns: { id: string; number: string; total: string; credited: string; refunded: string; reason: string; occurred_at: string; user: string; serials: string[] }[];
};

export function PurchaseView() {
  const id = useSearchParams().get("id") ?? "";
  const { t, money, quantity, unit, day, fullDay } = useI18n();
  const { can } = useSession();
  const [returning, setReturning] = useState(false);
  const view = useQuery({ queryKey: ["purchase", id], queryFn: () => api<{ data: Purchase }>("GET", `purchases/${id}`).then((r) => r.data) });
  if (view.error) return <LoadError error={view.error} retry={() => view.refetch()} />;
  if (!view.data) return <Loading />;
  const p = view.data;
  const total = (label: string, value: string, strong = false) => <div className={`flex justify-between py-1.5 ${strong ? "text-xl font-bold" : ""}`}><dt>{label}</dt><dd className="num">{money(value)}</dd></div>;
  return (
    <>
      <PageHead title={`${t("entry.purchase")} ${p.number}`}>
        {can("manage_purchases") && p.items.some((item) => compareQuantity(item.quantity, item.returned) > 0) && <Button onClick={() => setReturning(true)}>{t("back.start")}</Button>}
      </PageHead>
      <p className="px-4 pb-4 text-lg lg:px-8">
        {p.supplier ? <Link className="font-medium text-brand-ink underline underline-offset-4" href={`/suppliers/view?id=${p.supplier.id}`}>{p.supplier.name}</Link> : t("purchase.supplier.none")}
        <span className="num text-ink-2">, {day(p.occurred_at)}{p.reference && `, ${p.reference}`}{p.vat_invoice_number && `, ${t("mushak.supplier_invoice")} ${p.vat_invoice_number}${p.vat_invoice_date ? ` (${day(p.vat_invoice_date)})` : ""}`}</span>
      </p>
      <ul className="divide-y divide-line border-y border-line bg-sheet">
        {p.items.map((item) => (
          <li key={item.id} className="flex items-baseline justify-between gap-4 px-4 py-3 lg:px-8">
            <span><span className="block font-medium">{item.name}</span><span className="num text-ink-2">{quantity(item.quantity)} {unit(item.unit)} × {money(item.unit_cost)}</span>
              {item.expires_on && <span className="block text-sm text-ink-2">{t("expiry.date")} {fullDay(item.expires_on)}{item.batch_no && `, ${item.batch_no}`}</span>}
              {item.serials.length > 0 && <span className="block text-sm break-words text-ink-2">{item.serials.join(", ")}</span>}
              {!isZero(item.returned) && <span className="block text-sm font-medium">{t("return.on_receipt")} {quantity(item.returned)} {unit(item.unit)}</span>}
            </span>
            <span className="num font-semibold">{money(item.line_total)}</span>
          </li>
        ))}
      </ul>
      <dl className="ml-auto max-w-sm px-4 py-4 lg:px-8">
        {!isZero(p.discount) && total(t("receipt.subtotal"), p.subtotal)}
        {!isZero(p.discount) && total(t("pos.discount"), `-${p.discount}`)}
        {total(t("common.total"), p.total, true)}
        {!isZero(p.vat) && total(t("vat.included"), p.vat)}
        {!isZero(p.vat_credit) && total(t("mushak.claimed"), p.vat_credit)}
        {total(t("supplier.credit"), p.paid)}
        {!isZero(p.due) && total(t("receipt.due"), p.due)}
      </dl>
      {p.returns.length > 0 && (
        <ul className="divide-y divide-line border-y border-line bg-sheet">
          {p.returns.map((back) => (
            <li key={back.id} className="flex items-baseline justify-between gap-4 px-4 py-3 lg:px-8">
              <span><span className="block font-medium">{t("back.row", { number: back.number })}</span><span className="text-sm text-ink-2">{[day(back.occurred_at), back.reason, !isZero(back.credited) && t("back.credited", { amount: money(back.credited) }), !isZero(back.refunded) && t("back.refunded", { amount: money(back.refunded) })].filter(Boolean).join(", ")}</span></span>
              <span className="num font-semibold">−{money(back.total)}</span>
            </li>
          ))}
        </ul>
      )}
      {returning && <PurchaseReturnForm purchase={p} onClose={() => setReturning(false)} />}
    </>
  );
}

function PurchaseReturnForm({ purchase, onClose }: { purchase: Purchase; onClose: () => void }) {
  const { t, money, quantity, unit, fullDay } = useI18n();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [serials, setSerials] = useState<Record<string, string[]>>({});
  const [settle, setSettle] = useState<"due_first" | "refund">("due_first");
  const [method, setMethod] = useState<Method>("cash");
  const [reason, setReason] = useState("");
  const gone = new Set(purchase.returns.flatMap((r) => r.serials));
  const rows = purchase.items.map((item) => ({ ...item, left: sumQuantity(item.quantity, `-${item.returned}`) })).filter((item) => !isZero(item.left));
  const typed = rows.map((item) => ({ item, value: amounts[item.id] ?? "" })).filter(({ value }) => value !== "" && !isZero(parseNumber(value, 3) ?? "1"));
  const valid = typed.length > 0 && typed.every(({ item, value }) => { const q = parseNumber(value, 3); return q !== null && compareQuantity(q, item.left) <= 0; });
  const total = valid ? typed.reduce((sum, { item, value }) => sum + landedShare(item, parseNumber(value, 3)!), 0n) : 0n;
  const save = useSave(() => api("POST", `purchases/${purchase.id}/returns`, {
    client_id: clientId, settle: purchase.supplier ? settle : "refund", method, reason: reason.trim(),
    items: typed.map(({ item, value }) => ({ purchase_item_id: item.id, quantity: parseNumber(value, 3), ...(item.serials.length > 0 && { serials: serials[item.id] ?? [] }) })),
  }), { onSuccess: () => { toast(t("back.done")); onClose(); } });
  const put = (id: string, value: string) => { setAmounts((all) => ({ ...all, [id]: value })); save.reset(); };

  return (
    <Dialog title={t("back.start")} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div>
          <p className="mb-2 text-ink-2">{t("back.lead")}</p>
          <ul className="divide-y divide-line border-y border-line">
            {rows.map((item) => {
              const value = amounts[item.id] ?? "";
              const parsed = parseNumber(value, 3);
              return (
                <li key={item.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0"><span className="block font-medium">{item.name}</span><span className="text-sm text-ink-2">{t("back.bought", { bought: quantity(item.quantity), unit: unit(item.unit) })}{!isZero(item.returned) && `, ${t("back.left", { left: quantity(item.left) })}`}{item.expires_on && `, ${t("expiry.date")} ${fullDay(item.expires_on)}`}{item.batch_no && `, ${item.batch_no}`}</span></span>
                    {item.serials.length === 0 && (
                      <span className="flex w-40 shrink-0 gap-2 [&_label]:sr-only">
                        <NumberField decimals={3} label={[`${t("pos.quantity")}: ${item.name}`, item.batch_no].filter(Boolean).join(" ")} placeholder="0" value={value} error={parsed && compareQuantity(parsed, item.left) > 0 ? t("back.left", { left: quantity(item.left) }) : undefined} onChange={(v) => put(item.id, v)} className="text-right" />
                        <Button className="px-3" onClick={() => put(item.id, item.left)}>{t("common.all")}</Button>
                      </span>
                    )}
                  </div>
                  {item.serials.length > 0 && <SerialPick name={item.name} known={item.serials.filter((serial) => !gone.has(serial))} value={serials[item.id] ?? []} onChange={(next) => { setSerials((all) => ({ ...all, [item.id]: next })); put(item.id, String(next.length)); }} />}
                </li>
              );
            })}
          </ul>
        </div>
        {valid && <p className="flex items-baseline justify-between border-y border-line-strong py-3 text-lg"><span className="font-semibold">{t("back.total")}</span><strong className="num text-3xl font-bold">{money(fromPaisa(total))}</strong></p>}
        {purchase.supplier && <Choice label={t("return.settle")} value={settle} onChange={setSettle} options={[{ value: "due_first", label: t("back.due_first") }, { value: "refund", label: t("back.refund") }]} />}
        {purchase.supplier && settle === "due_first" && <p className="-mt-3 text-sm text-ink-2">{t("back.due_first.hint")}</p>}
        <Choice label={t("back.method")} value={method} onChange={setMethod} options={methods} />
        <TextField label={t("return.reason")} value={reason} onChange={setReason} maxLength={255} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={!valid || !reason.trim()}>{t("return.save")}</Button>
      </form>
    </Dialog>
  );
}
