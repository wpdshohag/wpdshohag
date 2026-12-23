"use client";

import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { PartyForm } from "@/components/party";
import { useToast } from "@/components/providers";
import { SerialEntry } from "@/components/serials";
import { Button, Choice, ErrorNote, inputClass, NumberField, PageHead, SearchBox, SelectField, TextField, useMethodOptions } from "@/components/ui";
import { api, type Method, type Page, type Party, type Product } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { StringKey } from "@/lib/strings";
import { fromPaisa, isZero, lineTotal, paisa, parseNumber } from "@/lib/money";
import { dhakaDate } from "@/lib/date";
import { newClientId, useSave, useShopDetails } from "@/lib/session";

/** One product may be on the bill twice, once for each batch. */
type Line = { key: string; product: Product; quantity: string; cost: string; batch: string; expires: string; serials: string[] };
const emptyLine = (product: Product, cost: string): Line => ({ key: newClientId(), product, quantity: "", cost, batch: "", expires: "", serials: [] });

export default function NewPurchasePage() {
  const { t, money, quantity: formatQuantity, unit } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const methods = useMethodOptions();
  const [clientId] = useState(newClientId);
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [reference, setReference] = useState("");
  const [discount, setDiscount] = useState("");
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [vat, setVat] = useState("");
  const [challan, setChallan] = useState("");
  const [challanDate, setChallanDate] = useState(() => dhakaDate());
  const [claim, setClaim] = useState(true);
  const query = useDeferredValue(search.trim());
  const found = useQuery({ queryKey: ["products", "buy", query], enabled: query !== "", queryFn: () => api<Page<Product>>("GET", `products?${new URLSearchParams({ search: query, per_page: "8" })}`) });
  const suppliers = useQuery({ queryKey: ["supplier", "options"], queryFn: () => api<Page<Party>>("GET", "suppliers?per_page=200").then((r) => r.data) });

  const subtotal = lines.reduce((sum, l) => sum + lineTotal(parseNumber(l.cost) ?? "0", parseNumber(l.quantity, 3) ?? "0"), 0n);
  const money0 = (value: string) => (value === "" ? "0" : parseNumber(value));
  const total = subtotal - paisa(money0(discount) ?? "0");
  const due = total - paisa(money0(paid) ?? "0");
  // VAT sits inside the total. Goods without VAT carry none of it, and the shop gets it back only on goods it sells at 15%.
  const shopRate = useShopDetails().data?.vat_rate ?? null;
  const rate = (l: Line) => Number(l.product.vat_rate ?? shopRate);
  const taxed = lines.reduce((sum, l) => sum + (rate(l) ? lineTotal(parseNumber(l.cost) ?? "0", parseNumber(l.quantity, 3) ?? "0") : 0n), 0n);
  const vatAt15 = subtotal > 0n && total > 0n ? (taxed * total * 15n) / (subtotal * 115n) : 0n;
  const hasVat = shopRate !== null && !!parseNumber(vat) && !isZero(parseNumber(vat)!);
  const noClaim: StringKey | null = !lines.some((l) => rate(l) === 15) ? "mushak.claim.rate" : !suppliers.data?.find((s) => s.id === supplierId)?.vat_number ? "mushak.claim.bin" : !challan.trim() ? "mushak.claim.number" : null;
  const linesOk = lines.length > 0 && lines.every((l) => { const q = parseNumber(l.quantity, 3); return q && !isZero(q) && parseNumber(l.cost) && (l.serials.length === 0 || Number(q) === l.serials.length); });
  const needsSupplier = due > 0n && !supplierId;
  const ok = linesOk && money0(discount) !== null && money0(paid) !== null && total >= 0n && due >= 0n && !needsSupplier && (shopRate === null || money0(vat) !== null);

  const add = (product: Product) => {
    if (!lines.some((l) => l.product.id === product.id)) setLines([...lines, emptyLine(product, product.average_cost && !isZero(product.average_cost) ? product.average_cost.replace(/\.00$/, "") : "")]);
    setSearch("");
  };
  const change = (key: string, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const repeat = (line: Line) => setLines((all) => all.flatMap((l) => (l.key === line.key ? [l, emptyLine(l.product, l.cost)] : [l])));
  const save = useSave(() => api("POST", "purchases", {
    client_id: clientId, supplier_id: supplierId || null, reference: reference.trim() || null, discount: money0(discount), paid: money0(paid), method,
    ...(hasVat && { vat: parseNumber(vat), vat_claim: claim && !noClaim, vat_invoice_number: challan.trim() || null, vat_invoice_date: challanDate || null }),
    items: lines.map((l) => ({ variant_id: l.product.id, ...(l.expires && { expires_on: l.expires, batch_no: l.batch.trim() || null }), ...(l.serials.length > 0 && { serials: l.serials }), quantity: parseNumber(l.quantity, 3), unit_cost: parseNumber(l.cost) })),
  }), { onSuccess: () => { toast(t("purchase.done")); router.push("/purchases"); } });

  return (
    <>
      <PageHead title={t("purchase.new")} />
      <form className="lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start" onSubmit={(e) => { e.preventDefault(); if (ok) save.mutate(); }}>
        <section>
          <div className="relative px-4 pb-4 lg:pr-0 lg:pl-8">
            <div className="[&_input]:max-w-none"><SearchBox value={search} onChange={setSearch} placeholder={t("purchase.add_item")} /></div>
            {query && found.data && (
              <ul className="absolute inset-x-4 z-10 divide-y divide-line rounded-b-md border border-line-strong bg-sheet lg:right-0 lg:left-8">
                {found.data.data.length === 0 && <li className="px-3 py-3 text-ink-2">{t("common.nothing")}</li>}
                {found.data.data.map((product) => (
                  <li key={product.id}><button type="button" onClick={() => add(product)} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left hover:bg-sunk"><span className="font-medium">{product.name}</span><span className="num text-ink-2">{t("pos.left", { stock: formatQuantity(product.stock), unit: unit(product.unit) })}</span></button></li>
                ))}
              </ul>
            )}
          </div>
          <ErrorNote error={found.error ?? suppliers.error} />
          <ul className="divide-y divide-line border-y border-line bg-sheet">
            {lines.length === 0 && <li className="px-4 py-10 text-ink-2 lg:px-8">{t("purchase.items.none")}</li>}
            {lines.map((line) => (
              <li key={line.key} className="px-4 py-3 lg:px-8">
                <div className="flex items-center justify-between"><span className="text-lg font-medium">{line.product.name}</span>
                  <button type="button" aria-label={`${t("pos.remove")}: ${line.product.name}`} onClick={() => setLines(lines.filter((l) => l !== line))} className="grid size-9 place-items-center rounded-md text-ink-3 hover:bg-khata-soft hover:text-khata"><X size={18} aria-hidden /></button></div>
                <div className="mt-1 grid grid-cols-[1fr_1fr_auto] items-end gap-3">
                  <label className="text-sm text-ink-2">{t("purchase.quantity")} ({unit(line.product.unit)})<input inputMode="decimal" required className={`${inputClass} num mt-0.5 text-base text-ink`} value={line.quantity} aria-invalid={line.quantity !== "" && !parseNumber(line.quantity, 3)} onChange={(e) => change(line.key, { quantity: e.target.value })} /></label>
                  <label className="text-sm text-ink-2">{t("purchase.unit_cost")}<input inputMode="decimal" required className={`${inputClass} num mt-0.5 text-base text-ink`} value={line.cost} aria-invalid={line.cost !== "" && !parseNumber(line.cost)} onChange={(e) => change(line.key, { cost: e.target.value })} /></label>
                  <span className="num flex min-h-11 min-w-24 items-center justify-end text-lg font-semibold">{money(fromPaisa(lineTotal(parseNumber(line.cost) ?? "0", parseNumber(line.quantity, 3) ?? "0")))}</span>
                </div>
                {line.product.tracks_expiry && (
                  <div className="mt-2 flex flex-wrap items-end gap-3">
                    <label className="text-sm text-ink-2">{t("expiry.date")}<input type="date" className={`${inputClass} mt-0.5 text-base text-ink`} value={line.expires} onChange={(e) => change(line.key, { expires: e.target.value })} /></label>
                    <label className="min-w-0 flex-1 text-sm text-ink-2">{t("expiry.batch")}<input className={`${inputClass} mt-0.5 text-base text-ink`} maxLength={60} value={line.batch} onChange={(e) => change(line.key, { batch: e.target.value })} /></label>
                    <Button look="quiet" className="px-2" onClick={() => repeat(line)}>{t("expiry.another")}</Button>
                  </div>
                )}
                {line.product.tracks_serials && (
                  <>
                    <SerialEntry name={line.product.name} value={line.serials} needed={line.serials.length ? Number(parseNumber(line.quantity, 3) ?? "0") : undefined}
                      onChange={(serials) => change(line.key, { serials, ...(serials.length > Number(parseNumber(line.quantity, 3) ?? "0") && { quantity: String(serials.length) }) })} />
                    {line.serials.length === 0 && <p className="mt-1 text-sm text-ink-2">{t("serial.optional")}</p>}
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-4 px-4 py-6 lg:px-8 lg:pt-0">
          <SelectField label={t("purchase.supplier")} value={supplierId} onChange={(v) => (v === "new" ? setAddingSupplier(true) : setSupplierId(v))} error={linesOk && needsSupplier ? t("error.supplier_required") : undefined}>
            <option value="">{t("purchase.supplier.none")}</option>
            {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="new">+ {t("supplier.add")}</option>
          </SelectField>
          <TextField optional label={t("purchase.reference")} value={reference} onChange={setReference} maxLength={60} />
          <NumberField optional label={t("pos.discount")} value={discount} onChange={setDiscount} />
          <p className="flex items-baseline justify-between border-t border-line-strong pt-3"><span className="text-lg font-semibold">{t("common.total")}</span><strong className="num text-3xl font-bold">{money(fromPaisa(total))}</strong></p>
          {shopRate !== null && (
            <div className="space-y-4 border-y border-line py-4">
              <div className="flex items-end gap-2"><div className="flex-1"><NumberField optional label={t("mushak.purchase_vat")} value={vat} onChange={setVat} /></div>{vatAt15 > 0n && vat === "" && <Button onClick={() => setVat(fromPaisa(vatAt15).replace(/\.00$/, ""))}>{t("mushak.at_15")}</Button>}</div>
              {hasVat && <TextField optional label={t("mushak.supplier_invoice")} value={challan} onChange={setChallan} maxLength={60} />}
              {hasVat && <TextField type="date" label={t("mushak.supplier_invoice.date")} value={challanDate} max={dhakaDate()} onChange={setChallanDate} />}
              {hasVat && <label className={`flex gap-3 ${noClaim ? "" : "cursor-pointer"}`}><input type="checkbox" className="mt-1 size-5 accent-green" disabled={!!noClaim} checked={claim && !noClaim} onChange={(e) => setClaim(e.target.checked)} /><span><span className="font-medium">{t("mushak.claim")}</span><span className="block text-ink-2">{t(noClaim ?? "mushak.claim.hint")}</span></span></label>}
            </div>
          )}
          <div className="flex items-end gap-2"><div className="flex-1"><NumberField label={t("purchase.paid")} value={paid} onChange={setPaid} error={due < 0n ? t("error.payment_too_large") : undefined} /></div>{total > 0n && due > 0n && <Button onClick={() => setPaid(fromPaisa(total).replace(/\.00$/, ""))}>{t("pos.full")}</Button>}</div>
          {paid !== "" && <Choice label={t("method.label")} value={method} options={methods} onChange={setMethod} />}
          {due > 0n && <p className="flex justify-between font-semibold text-khata"><span>{t("purchase.due")}</span><span className="num">{money(fromPaisa(due))}</span></p>}
          <ErrorNote error={save.error} />
          <Button type="submit" look="primary" className="min-h-13 w-full text-lg" busy={save.isPending} disabled={!ok}>{t("purchase.save")}</Button>
        </section>
      </form>
      {addingSupplier && <PartyForm kind="supplier" onClose={() => setAddingSupplier(false)} onSaved={(s) => setSupplierId(s.id)} />}
    </>
  );
}
