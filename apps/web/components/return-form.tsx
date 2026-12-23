"use client";

import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { api, type Method, type Sale } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { compareQuantity, isZero, parseNumber, sumQuantity } from "@/lib/money";
import { newClientId, useSave } from "@/lib/session";
import { SerialPick } from "./serials";
import { useToast } from "./providers";
import { Button, Choice, Dialog, ErrorNote, NumberField, TextField, useMethodOptions } from "./ui";

type Quote = { total: string; credited: string; refunded: string };

/** Some or all goods of a sale come back. The server works out the amount, so the discount is shared fairly. */
export function ReturnForm({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { t, money, quantity, unit } = useI18n();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [serials, setSerials] = useState<Record<string, string[]>>({});
  const [restock, setRestock] = useState<"good" | "damaged">("good");
  const [settle, setSettle] = useState<"due_first" | "refund">("due_first");
  const [method, setMethod] = useState<Method>("cash");
  const [reason, setReason] = useState("");

  const back = new Set(sale.returns.flatMap((r) => r.serials));
  const rows = sale.items.map((item) => ({ ...item, left: sumQuantity(item.quantity, `-${item.returned}`), numbered: compareQuantity(item.quantity, String(item.serials.length)) === 0 })).filter((item) => !isZero(item.left));
  const typed = rows.map((item) => ({ item, value: amounts[item.id] ?? "" })).filter(({ value }) => value !== "" && !isZero(parseNumber(value, 3) ?? "1"));
  const valid = typed.length > 0 && typed.every(({ item, value }) => { const q = parseNumber(value, 3); return q !== null && compareQuantity(q, item.left) <= 0; });
  const items = typed.map(({ item, value }) => ({ sale_item_id: item.id, quantity: parseNumber(value, 3), ...(!!serials[item.id]?.length && { serials: serials[item.id] }) }));
  const wanted = useDeferredValue(JSON.stringify({ items, settle }));
  const quote = useQuery({
    queryKey: ["sale", sale.id, "return", wanted], enabled: valid, placeholderData: (previous) => previous,
    queryFn: () => api<{ data: Quote }>("POST", `sales/${sale.id}/returns/quote`, JSON.parse(wanted)).then((r) => r.data),
  });
  const save = useSave(() => api("POST", `sales/${sale.id}/returns`, { client_id: clientId, items, settle, method, restock: restock === "good", reason: reason.trim() }), {
    onSuccess: () => { toast(t("return.done")); onClose(); },
  });

  return (
    <Dialog title={t("return.start")} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div>
          <p className="mb-2 text-ink-2">{t("return.lead")}</p>
          <ul className="divide-y divide-line border-y border-line">
            {rows.map((item) => {
              const value = amounts[item.id] ?? "";
              const over = parseNumber(value, 3) !== null && compareQuantity(parseNumber(value, 3)!, item.left) > 0;
              return (
                <li key={item.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0"><span className="block font-medium">{item.name}</span><span className="text-sm text-ink-2">{t("return.sold", { sold: quantity(item.quantity), unit: unit(item.unit) })}{!isZero(item.returned) && `, ${t("return.left", { left: quantity(item.left) })}`}</span></span>
                  {!item.numbered && <span className="flex w-40 shrink-0 gap-2 [&_label]:sr-only">
                    <NumberField decimals={3} label={`${t("pos.quantity")}: ${item.name}`} placeholder="0" value={value} error={over ? t("return.left", { left: quantity(item.left) }) : undefined} onChange={(v) => { setAmounts((a) => ({ ...a, [item.id]: v })); save.reset(); }} className="text-right" />
                    <Button className="px-3" onClick={() => { setAmounts((a) => ({ ...a, [item.id]: item.left })); save.reset(); }}>{t("common.all")}</Button>
                  </span>}
                  </div>
                  {item.numbered && <SerialPick name={item.name} value={serials[item.id] ?? []} known={item.serials.filter((serial) => !back.has(serial))}
                    onChange={(next) => { setSerials((s) => ({ ...s, [item.id]: next })); setAmounts((a) => ({ ...a, [item.id]: String(next.length) })); save.reset(); }} />}
                </li>
              );
            })}
          </ul>
        </div>
        <Choice label={t("return.condition")} value={restock} onChange={setRestock} options={[{ value: "good", label: t("return.good") }, { value: "damaged", label: t("return.damaged") }]} />
        {sale.customer && <Choice label={t("return.settle")} value={settle} onChange={setSettle} options={[{ value: "due_first", label: t("return.due_first") }, { value: "refund", label: t("return.refund") }]} />}
        {valid && quote.data && (
          <dl className="space-y-1 border-y border-line-strong py-3 text-lg">
            <div className="flex justify-between"><dt>{t("return.total")}</dt><dd className="num font-semibold">{money(quote.data.total)}</dd></div>
            {!isZero(quote.data.credited) && <div className="flex justify-between"><dt>{t("return.credited")}</dt><dd className="num font-semibold">{money(quote.data.credited)}</dd></div>}
            <div className="flex items-baseline justify-between"><dt className="font-semibold">{t("return.refunded")}</dt><dd className="num text-3xl font-bold">{money(quote.data.refunded)}</dd></div>
          </dl>
        )}
        {valid && quote.data && !isZero(quote.data.refunded) && <Choice label={t("return.method")} value={method} onChange={setMethod} options={methods} />}
        <TextField label={t("return.reason")} value={reason} onChange={setReason} maxLength={255} />
        <ErrorNote error={save.error ?? (valid ? quote.error : null)} />
        <Button type="submit" look="primary" className="w-full text-lg" busy={save.isPending} disabled={!valid || !quote.data || !reason.trim()}>{t("return.save")}</Button>
      </form>
    </Dialog>
  );
}
